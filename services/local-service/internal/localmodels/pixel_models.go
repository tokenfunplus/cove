package localmodels

const PixelPartyXLID = "pixel-party-xl"

const sdxlBase = "https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/resolve/462165984030d82259a11f4367a4eed129e94a7b/"
const pixelPartyRevision = "e9ff227b23ee60761aa253a42d949e1737606077"

var pixelPartyXL = pixelModel(PixelPartyXLID, "Pixel Party XL", pixelPartyRevision, 128,
	processingFile("unet/diffusion_pytorch_model.safetensors", 5135149760, "ada8d88a0a7fe5417d4d63ee4a66897383ec682c1cd54f083acbfd47a57e7779",
		"https://huggingface.co/pixelparty/pixel-party-xl/resolve/"+pixelPartyRevision+"/diffusion_pytorch_model.safetensors"),
	processingFile("text_encoder/model.safetensors", 246144152, "660c6f5b1abae9dc498ac2d21e1347d2abdb0cf6c0c0c8576cd796491d9a6cdd", sdxlBase+"text_encoder/model.fp16.safetensors"),
	processingFile("text_encoder_2/model.safetensors", 1389382176, "ec310df2af79c318e24d20511b601a591ca8cd4f1fce1d8dff822a356bcdb1f4", sdxlBase+"text_encoder_2/model.fp16.safetensors"),
	processingFile("vae/diffusion_pytorch_model.safetensors", 334643238, "1b909373b28f2137098b0fd9dbc6f97f8410854f31f84ddc9fa04b077b0ace2c",
		"https://huggingface.co/madebyollin/sdxl-vae-fp16-fix/resolve/207b116dae70ace3637169f1ddd2434b91b3a8cd/diffusion_pytorch_model.safetensors"),
)

var miniPixel = pixelModel("mini-pixel-art-m-p1", "mini-pixel-art M-P1", "bd954d7888f863e37a6af8846bb523bf6aec214f", 16,
	processingFile("model.onnx", 17670779, "9463bbafc304d173488a736bfc1dac7c407883d8b792a5968fdb40637428e747",
		"https://huggingface.co/AnticPan/mini-pixel-art/resolve/bd954d7888f863e37a6af8846bb523bf6aec214f/m-p1/model.onnx"),
	processingFile("vocab.json", 192974, "a4568a00cc140e9b321f26a31bbed91dd15e9a664fa3f65b90e269d228456178",
		"https://huggingface.co/AnticPan/mini-pixel-art/resolve/bd954d7888f863e37a6af8846bb523bf6aec214f/vocab.json"),
	processingFile("palette.bin", 12291, "c847f2c7a43df1354a77813c5dc68a2cefbcac211b0ac4159d7d91480a990650",
		"https://huggingface.co/AnticPan/mini-pixel-art/resolve/bd954d7888f863e37a6af8846bb523bf6aec214f/palette.bin"),
)

var ubaNova = pixelModel("ubanova-32", "UbaNova-32", "71bb467922753a80f30306d45de370b01c7fa23c", 32,
	processingFile("model.pt", 85730575, "d5c97d774b53ef01a13f29fe88ae901420736eac4580f21ec174f4bba0fe9c7c",
		"https://huggingface.co/ubanova/UbaNova-32/resolve/71bb467922753a80f30306d45de370b01c7fa23c/model32_v11.pt"),
	processingFile("palette.npy", 12419, "bad6e5a7e34f663c0233119807a9840dd966b6c4f1b847f6fc166bf476fdf6dc",
		"https://huggingface.co/ubanova/UbaNova-32/resolve/71bb467922753a80f30306d45de370b01c7fa23c/palette.npy"),
	processingFile("encoder.onnx", 64070791, "18845f2ccc35223bb7fec403383a131154b11ac0918df25cf51986df5efd3a21",
		"https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/6b7c523703ae26e39be4b03774966f8571c7f523/onnx/text_model_int8.onnx"),
	processingFile("tokenizer.json", 2224119, "f7f3b7af117d467b58374797691a6438d3e6b9e9cef800dfd5dced7f697a90cd",
		"https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/6b7c523703ae26e39be4b03774966f8571c7f523/tokenizer.json"),
)

var pixel32 = pixelModel("pixel32-bilingual", "Pixel32 Bilingual v3 Reflow", "c6ea60e8664ca28dd7deeda366a69d10f0e6296a", 32,
	processingFile("model.onnx", 60150564, "25d7866ee94027ea61cf0b4672ddfe6bb23fb50cd981eeee547e784433845d95",
		"https://huggingface.co/dlwj/pixel32-bilingual/resolve/c6ea60e8664ca28dd7deeda366a69d10f0e6296a/v3_reflow/pixflow32_student_int8.onnx"),
	processingFile("encoder.onnx", 132577068, "bad7bae6a34977c1f8293c529051ce0abead0bffdf523101deb057c0c8448b83",
		"https://huggingface.co/dlwj/pixel32-bilingual/resolve/c6ea60e8664ca28dd7deeda366a69d10f0e6296a/onnx/siglip2_enzh/text_model_enzh_int8.onnx"),
	processingFile("remap.bin", 512000, "a9c81e6f2b529cf90400d48a244088d4f1856ff7327321036a62c8434bcc0050",
		"https://huggingface.co/dlwj/pixel32-bilingual/resolve/c6ea60e8664ca28dd7deeda366a69d10f0e6296a/onnx/siglip2_enzh/vocab_remap.bin"),
	processingFile("tokenizer.json", 34363039, "cb9140fae3ac5122c972d37adf83e1248471a38147ad76f8215c8872c6fd8322",
		"https://huggingface.co/google/siglip2-base-patch16-224/resolve/75de2d55ec2d0b4efc50b3e9ad70dba96a7b2fa2/tokenizer.json"),
)

func pixelModel(id, name, revision string, size int, assets ...processingAsset) Model {
	model := processingModel(id, name, "text_to_image", revision, assets...)
	model.SpriteSize = size
	return model
}
