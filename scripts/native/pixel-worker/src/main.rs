//! One prompt on stdin, one native-resolution RGBA PNG on stdout.
mod mini;
mod pixel32;
mod siglip;
mod ubanova;

use anyhow::{Context, Result, ensure};
use ort::session::Session;
use std::{
    io::{self, Read},
    path::Path,
};
use tokenizers::{PaddingParams, PaddingStrategy, Tokenizer, TruncationParams};

fn session(file: &Path) -> Result<Session> {
    Ok(Session::builder()?
        .with_intra_threads(4)
        .map_err(|err| anyhow::anyhow!("{err}"))?
        .commit_from_file(file)?)
}

fn tokenizer(root: &Path, length: usize, pad_id: u32) -> Result<Tokenizer> {
    let mut tokenizer =
        Tokenizer::from_file(root.join("tokenizer.json")).map_err(anyhow::Error::msg)?;
    tokenizer
        .with_truncation(Some(TruncationParams {
            max_length: length,
            ..Default::default()
        }))
        .map_err(anyhow::Error::msg)?;
    tokenizer.with_padding(Some(PaddingParams {
        strategy: PaddingStrategy::Fixed(length),
        pad_id,
        ..Default::default()
    }));
    Ok(tokenizer)
}

fn main() -> Result<()> {
    let args: Vec<_> = std::env::args_os().collect();
    let text_mode = args.len() == 4 && args[2] == "siglip-text";
    ensure!(
        args.len() == 3 || text_mode,
        "Expected a verified bundle and model ID"
    );
    let root = Path::new(&args[1]);
    let executable = std::env::current_exe()?;
    ort::init_from(
        executable
            .parent()
            .context("Missing runtime directory")?
            .join("libonnxruntime.dylib"),
    )?
    .commit();
    if text_mode {
        return siglip::embed(root, Path::new(&args[3]));
    }
    let mut prompt = String::new();
    io::stdin().take(4001).read_to_string(&mut prompt)?;
    let prompt = prompt.trim();
    ensure!(
        !prompt.is_empty() && prompt.chars().count() <= 1000,
        "Invalid image description"
    );
    let (size, pixels) = match args[2].to_str() {
        Some("mini-pixel-art-m-p1") => (16, mini::generate(root, prompt)?),
        Some("ubanova-32") => (32, ubanova::generate(root, prompt)?),
        Some("pixel32-bilingual") => (32, pixel32::generate(root, prompt)?),
        _ => anyhow::bail!("Unknown pixel model"),
    };
    let mut encoder = png::Encoder::new(io::stdout().lock(), size, size);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.write_header()?.write_image_data(&pixels)?;
    Ok(())
}
