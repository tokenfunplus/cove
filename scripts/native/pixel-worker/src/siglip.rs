// Reuse the packaged tokenizer and ONNX library for the matching text tower.
use anyhow::{Result, ensure};
use ort::value::Tensor;
use std::{fs, path::Path};

pub fn embed(root: &Path, path: &Path) -> Result<()> {
    let query = fs::read_to_string(path)?;
    ensure!(query.chars().count() <= 400, "Query is too long");
    let tokenizer = super::tokenizer(root, 64, 0)?;
    let tokens = tokenizer
        .encode(query.trim().to_lowercase(), true)
        .map_err(anyhow::Error::msg)?;
    let ids: Vec<i64> = tokens.get_ids().iter().map(|&v| i64::from(v)).collect();
    let mut tower = super::session(&root.join("text_model_int8.onnx"))?;
    let output = tower.run(ort::inputs![Tensor::from_array(([1, 64], ids))?])?;
    let values = output["pooler_output"].try_extract_tensor::<f32>()?.1;
    ensure!(
        values.len() == 768 && values.iter().all(|v| v.is_finite()),
        "Invalid text features"
    );
    serde_json::to_writer(
        std::io::stdout().lock(),
        &serde_json::json!({"vector":values}),
    )?;
    Ok(())
}
