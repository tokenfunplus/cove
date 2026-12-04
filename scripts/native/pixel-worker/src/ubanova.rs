use anyhow::{Context, Result, ensure};
use candle_core::{DType, Device, IndexOp, Module, Tensor};
use candle_nn::{LayerNorm, Linear, VarBuilder, kv_cache::KvCache, layer_norm, linear};
use onnx_protobuf::{Message, ModelProto};
use rand::Rng;
use std::{fs, path::Path};

// UbaNova conditions on every CLIP token. The published quantized encoder
// exposes the pooled projection. Select its final normalized token states in memory.
fn encode(root: &Path, prompt: &str) -> Result<Tensor> {
    const HIDDEN: &str = "/text_model/final_layer_norm/Add_1_output_0";
    let tokenizer = super::tokenizer(root, 32, 49407)?;
    let mut ids = Vec::new();
    for caption in [prompt, ""] {
        let encoding = tokenizer
            .encode(caption, true)
            .map_err(anyhow::Error::msg)?;
        ids.extend(encoding.get_ids().iter().map(|x| *x as i64));
    }
    let mut model = ModelProto::parse_from_bytes(&fs::read(root.join("encoder.onnx"))?)?;
    let graph = model.graph.as_mut().context("Missing CLIP graph")?;
    let hidden = graph
        .value_info
        .iter()
        .find(|info| info.name == HIDDEN)
        .context("Missing CLIP token states")?
        .clone();
    graph.output = vec![hidden];
    let mut session = ort::session::Session::builder()?
        .with_intra_threads(4)
        .map_err(|err| anyhow::anyhow!("{err}"))?
        .commit_from_memory(&model.write_to_bytes()?)?;
    let output = session.run(ort::inputs![ort::value::Tensor::from_array((
        [2, 32],
        ids
    ))?])?;
    Ok(Tensor::from_slice(
        output[HIDDEN].try_extract_tensor::<f32>()?.1,
        (2, 32, 512),
        &Device::Cpu,
    )?)
}

struct Block {
    attention_norm: LayerNorm,
    qkv: Linear,
    projection: Linear,
    mlp_norm: LayerNorm,
    expand: Linear,
    contract: Linear,
    cache: KvCache,
}

impl Block {
    fn load(v: VarBuilder) -> candle_core::Result<Self> {
        Ok(Self {
            attention_norm: layer_norm(512, 1e-5, v.pp("ln1"))?,
            qkv: linear(512, 1536, v.pp("qkv"))?,
            projection: linear(512, 512, v.pp("proj"))?,
            mlp_norm: layer_norm(512, 1e-5, v.pp("ln2"))?,
            expand: linear(512, 2048, v.pp("mlp.0"))?,
            contract: linear(2048, 512, v.pp("mlp.2"))?,
            cache: KvCache::new(2, 1059),
        })
    }

    fn forward(&mut self, x: &Tensor, mask: Option<&Tensor>) -> candle_core::Result<Tensor> {
        let (batch, time, _) = x.dims3()?;
        let flat = x.reshape((batch * time, 512))?;
        let qkv = self
            .qkv
            .forward(&self.attention_norm.forward(&flat)?)?
            .reshape((batch, time, 3, 8, 64))?;
        let heads = |i| qkv.i((.., .., i, .., ..))?.transpose(1, 2)?.contiguous();
        let q = heads(0)?;
        let (k, v) = self.cache.append(&heads(1)?, &heads(2)?)?;
        let scores = (q.matmul(&k.contiguous()?.t()?)? * 0.125)?;
        let scores = match mask {
            Some(m) => scores.broadcast_add(m)?,
            None => scores,
        };
        let attn = candle_nn::ops::softmax_last_dim(&scores)?
            .matmul(&v.contiguous()?)?
            .transpose(1, 2)?
            .reshape((batch * time, 512))?;
        let h = (&flat + self.projection.forward(&attn)?)?;
        let mlp = self
            .expand
            .forward(&self.mlp_norm.forward(&h)?)?
            .gelu_erf()?;
        (h + self.contract.forward(&mlp)?)?.reshape((batch, time, 512))
    }
}

fn sample(logits: &Tensor, rng: &mut impl Rng) -> Result<usize> {
    let rows = logits.to_vec2::<f32>()?;
    let guided: Vec<f32> = rows[0]
        .iter()
        .zip(&rows[1])
        .map(|(&c, &u)| u + 2.0 * (c - u))
        .collect();
    let max = guided.iter().copied().fold(f32::NEG_INFINITY, f32::max);
    let mut probs: Vec<_> = guided
        .iter()
        .enumerate()
        .map(|(i, x)| (i, (x - max).exp()))
        .collect();
    probs.sort_unstable_by(|a, b| b.1.total_cmp(&a.1));
    let cutoff = 0.9 * probs.iter().map(|p| p.1).sum::<f32>();
    let mut mass = 0.;
    let count = probs
        .iter()
        .position(|p| {
            mass += p.1;
            mass >= cutoff
        })
        .context("Invalid palette probabilities")?
        + 1;
    let mut draw = rng.random::<f32>() * mass;
    for &(index, p) in &probs[..count] {
        draw -= p;
        if draw <= 0. {
            return Ok(index);
        }
    }
    Ok(probs[count - 1].0)
}

pub fn generate(root: &Path, prompt: &str) -> Result<Vec<u8>> {
    let text = encode(root, prompt)?;
    let device = &Device::Cpu;
    let v = VarBuilder::from_pth_with_state(root.join("model.pt"), DType::F32, "model", device)?;
    let mut blocks = (0..12)
        .map(|i| Block::load(v.pp(format!("blocks.{i}"))))
        .collect::<candle_core::Result<Vec<_>>>()?;
    let token = v.get((4098, 512), "tok.weight")?;
    let pos = v.get((1, 1059, 512), "pos")?;
    let norm = layer_norm(512, 1e-5, v.pp("ln_f"))?;
    let head = linear(512, 4097, v.pp("head"))?;
    let palette = Tensor::read_npy(root.join("palette.npy"))?
        .flatten_all()?
        .to_vec1::<u8>()?;
    ensure!(palette.len() == 4097 * 3, "Invalid palette");
    let mut rng = rand::rng();
    let condition = (v.get((2, 512), "size_emb.weight")?.get(1)?
        + v.get((4, 512), "fill_emb.weight")?
            .get(rng.random_range(1..4))?)?;
    let condition = (condition
        + v.get((4, 512), "detail_emb.weight")?
            .get(rng.random_range(1..4))?)?;
    let bg = v.get((2, 512), "bg_emb.weight")?.get(0)?;
    let special =
        Tensor::stack(&[condition, bg, token.get(4097)?], 0)?.broadcast_as((2, 3, 512))?;
    let text = linear(512, 512, v.pp("text_proj"))?.forward(&text)?;
    let prefix = Tensor::cat(&[text, special], 1)?;
    let mut x = prefix.broadcast_add(&pos.narrow(1, 0, 35)?)?;
    let mask: Vec<f32> = (0..35 * 35)
        .map(|i| {
            if i % 35 > i / 35 {
                f32::NEG_INFINITY
            } else {
                0.
            }
        })
        .collect();
    let mask = Tensor::from_vec(mask, (35, 35), device)?;
    let mut pixels = Vec::with_capacity(4096);
    for i in 0..1024 {
        for block in &mut blocks {
            x = block.forward(&x, if i == 0 { Some(&mask) } else { None })?;
        }
        let last = x.i((.., x.dim(1)? - 1, ..))?.contiguous()?;
        let id = sample(&head.forward(&norm.forward(&last)?)?, &mut rng)?;
        pixels.extend_from_slice(&palette[3 * id..3 * id + 3]);
        pixels.push(if id == 0 { 0 } else { 255 });
        x = token
            .get(id)?
            .broadcast_add(&pos.narrow(1, 35 + i, 1)?)?
            .broadcast_as((2, 1, 512))?
            .contiguous()?;
    }
    Ok(pixels)
}
