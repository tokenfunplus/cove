use anyhow::{Result, ensure};
use ort::value::Tensor;
use rand_distr::{Distribution, StandardNormal};
use std::{fs, path::Path};

pub fn generate(root: &Path, prompt: &str) -> Result<Vec<u8>> {
    let tokenizer = super::tokenizer(root, 64, 0)?;
    let tokens = tokenizer
        .encode(prompt.to_lowercase(), true)
        .map_err(anyhow::Error::msg)?;
    let remap = fs::read(root.join("remap.bin"))?;
    ensure!(remap.len() == 256000 * 2, "Invalid SigLIP vocabulary map");
    let ids = tokens
        .get_ids()
        .iter()
        .map(|&id| {
            let i = id as usize * 2;
            remap
                .get(i..i + 2)
                .map(|b| u16::from_le_bytes([b[0], b[1]]) as i64)
                .unwrap_or(3)
        })
        .collect::<Vec<_>>();
    let mask = Tensor::from_array((
        [1, 64],
        tokens
            .get_attention_mask()
            .iter()
            .map(|&v| v != 0)
            .collect::<Vec<_>>(),
    ))?;
    let mut encoder = super::session(&root.join("encoder.onnx"))?;
    let text = encoder.run(ort::inputs![Tensor::from_array(([1, 64], ids))?])?;
    let mut flow = super::session(&root.join("model.onnx"))?;
    let tier = Tensor::from_array(([1], vec![1i64]))?;
    let mut velocity = |state: Vec<f32>, time: f32| -> Result<Vec<f32>> {
        let outputs = flow.run(ort::inputs![
            Tensor::from_array(([1, 4, 32, 32], state))?,
            Tensor::from_array(([1], vec![time]))?,
            text["last_hidden_state"].view(),
            text["pooler_output"].view(),
            mask.view(),
            tier.view()
        ])?;
        Ok(outputs["velocity"].try_extract_tensor::<f32>()?.1.to_vec())
    };
    let mut z: Vec<f32> = StandardNormal.sample_iter(rand::rng()).take(4096).collect();
    for t in [0.0, 0.5] {
        let initial = velocity(z.clone(), t)?;
        let midpoint = z.iter().zip(initial).map(|(x, v)| x + 0.25 * v).collect();
        let slope = velocity(midpoint, t + 0.25)?;
        for (x, v) in z.iter_mut().zip(slope) {
            *x += 0.5 * v;
        }
    }
    Ok(render(&z))
}

// Project visible OKLab samples onto a 20-colour palette. A medoid is an
// observed pixel, so palette refinement cannot introduce colours off the sprite.
fn render(z: &[f32]) -> Vec<u8> {
    let colors: Vec<[f32; 3]> = (0..1024)
        .map(|i| {
            [
                0.5 + 0.5 * z[i].clamp(-1., 1.),
                0.35 * z[1024 + i].clamp(-1., 1.),
                0.35 * z[2048 + i].clamp(-1., 1.),
            ]
        })
        .collect();
    let visible: Vec<_> = (0..1024).filter(|i| z[3072 + i] >= 0.).collect();
    let mut rgba = vec![0; 4096];
    if visible.is_empty() {
        return rgba;
    }
    let distance = |a: [f32; 3], b: [f32; 3]| {
        (a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)
    };
    let mut palette = vec![colors[visible[0]]];
    let mut nearest = vec![f32::INFINITY; visible.len()];
    while palette.len() < 20 {
        for (d, &i) in nearest.iter_mut().zip(&visible) {
            *d = d.min(distance(colors[i], *palette.last().unwrap()));
        }
        let (j, &d) = nearest
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .unwrap();
        if d <= 1e-8 {
            break;
        }
        palette.push(colors[visible[j]]);
    }
    let closest = |p: &[[f32; 3]], c| {
        p.iter()
            .enumerate()
            .min_by(|a, b| distance(*a.1, c).total_cmp(&distance(*b.1, c)))
            .unwrap()
            .0
    };
    for _ in 0..4 {
        let mut clusters = vec![Vec::new(); palette.len()];
        for &i in &visible {
            clusters[closest(&palette, colors[i])].push(i);
        }
        for (center, group) in palette.iter_mut().zip(clusters) {
            if group.is_empty() {
                continue;
            }
            let mut mean = [0.; 3];
            for &i in &group {
                for (m, c) in mean.iter_mut().zip(colors[i]) {
                    *m += c;
                }
            }
            for m in &mut mean {
                *m /= group.len() as f32;
            }
            let i = group
                .into_iter()
                .min_by(|a, b| distance(colors[*a], mean).total_cmp(&distance(colors[*b], mean)))
                .unwrap();
            *center = colors[i];
        }
    }
    for i in visible {
        let [light, a, b] = palette[closest(&palette, colors[i])];
        let l = (light + 0.39633778 * a + 0.21580376 * b).powi(3);
        let m = (light - 0.10556135 * a - 0.06385417 * b).powi(3);
        let s = (light - 0.08948418 * a - 1.291_485_5 * b).powi(3);
        let rgb = [
            4.0767417 * l - 3.3077116 * m + 0.2309699 * s,
            -1.268438 * l + 2.6097574 * m - 0.3413194 * s,
            -0.0041961 * l - 0.7034186 * m + 1.7076147 * s,
        ];
        for (out, c) in rgba[4 * i..4 * i + 3].iter_mut().zip(rgb) {
            let srgb = if c <= 0.0031308 {
                12.92 * c
            } else {
                1.055 * c.powf(1. / 2.4) - 0.055
            };
            *out = (srgb.clamp(0., 1.) * 255.).round() as u8;
        }
        rgba[4 * i + 3] = 255;
    }
    rgba
}
