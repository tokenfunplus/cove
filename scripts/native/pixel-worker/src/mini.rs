use anyhow::{Result, ensure};
use ort::value::Tensor;
use rand_distr::{Distribution, StandardNormal};
use regex::Regex;
use std::{collections::HashMap, fs, path::Path};

pub fn generate(root: &Path, prompt: &str) -> Result<Vec<u8>> {
    let vocab: HashMap<String, i64> = serde_json::from_slice(&fs::read(root.join("vocab.json"))?)?;
    let palette = fs::read(root.join("palette.bin"))?;
    ensure!(palette.len() == 4097 * 3, "Invalid sprite palette");
    let mut model = super::session(&root.join("model.onnx"))?;
    let mut ids = vec![0i64; 24];
    let words = Regex::new(r"[a-z0-9]+(?:[-'][a-z0-9]+)*")?;
    for (i, word) in words
        .find_iter(&prompt.to_ascii_lowercase())
        .take(12)
        .enumerate()
    {
        ids[i] = vocab.get(word.as_str()).copied().unwrap_or(1);
    }
    ids[12] = 2; // Unconditional caption in the second batch row.
    let ids = Tensor::from_array(([2, 12], ids))?;
    let mut noise: Vec<f32> = StandardNormal.sample_iter(rand::rng()).take(1024).collect();
    for step in 0..16 {
        let t = 1.0 - step as f32 * 0.95 / 15.0;
        let next = if step == 15 {
            0.0
        } else {
            1.0 - (step + 1) as f32 * 0.95 / 15.0
        };
        let batch = Tensor::from_array(([2, 4, 16, 16], noise.repeat(2)))?;
        let time = Tensor::from_array(([2], vec![t, t]))?;
        let prediction = model.run(ort::inputs![batch, time, ids.view()])?;
        let (_, values) = prediction["x"].try_extract_tensor::<f32>()?;
        let (cond, null) = values.split_at(1024);
        for (i, z) in noise.iter_mut().enumerate() {
            let x = null[i] + 1.5 * (cond[i] - null[i]);
            *z = next / t * *z + (1.0 - next / t) * x;
        }
    }
    let mut pixels = vec![0; 256 * 4];
    for (i, rgba) in pixels.chunks_exact_mut(4).enumerate() {
        if noise[768 + i] < 0.0 {
            continue;
        }
        let rgb = [noise[i], noise[256 + i], noise[512 + i]].map(|x| (x + 1.0) * 127.5);
        let distance = |color: &[u8]| -> f32 {
            color
                .iter()
                .zip(rgb)
                .map(|(&c, x)| (c as f32 - x).powi(2))
                .sum()
        };
        let nearest = palette
            .chunks_exact(3)
            .skip(1)
            .min_by(|a, b| distance(a).total_cmp(&distance(b)))
            .unwrap();
        rgba[..3].copy_from_slice(nearest);
        rgba[3] = 255;
    }
    Ok(pixels)
}
