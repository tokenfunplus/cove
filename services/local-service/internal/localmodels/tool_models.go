package localmodels

// Tool IDs are independent of the user-facing operation and installation path.
const (
	OrientID   = "pp-lcnet-doc-ori"
	TableID    = "slanet-plus"
	DenoiseID  = "gtcrn"
	SegmentsID = "silero-vad"
	CutoutID   = "sam21-tiny"
	LayoutID   = "pp-doclayout-v3"
	UnwarpID   = "uvdoc"
	DepthID    = "depth-anything-v2-small"
	EmbedID    = "siglip2-base"
	RerankID   = "qwen3-reranker-06b"
)

var toolModels = []Model{
	processingModel(OrientID, "PP-LCNet x1.0 Doc Ori", "tool", "7330ab7039123e46af2dc03154b9969aa412c61d",
		processingFile("inference.onnx", 6788069, "af9a0a4f317ff0709ce752067807f819cb15d883f8ecad89f28df1c6ee2d9c92", "https://huggingface.co/PaddlePaddle/PP-LCNet_x1_0_doc_ori_onnx/resolve/7330ab7039123e46af2dc03154b9969aa412c61d/inference.onnx"),
		processingFile("inference.yml", 766, "9e195eb729a8173588cd0e8a852c8b373aa606e79e77b4ac7d8346f5426caf26", "https://huggingface.co/PaddlePaddle/PP-LCNet_x1_0_doc_ori_onnx/resolve/7330ab7039123e46af2dc03154b9969aa412c61d/inference.yml"),
	),
	processingModel(TableID, "SLANet Plus", "tool", "7dbe640e127602bf506815e822c09758de73c482",
		processingFile("inference.onnx", 7782138, "7790c0c13ce064782c9d22ebeb16b4da8216f83d3ba576da962c106ef58386da", "https://huggingface.co/PaddlePaddle/SLANet_plus_onnx/resolve/7dbe640e127602bf506815e822c09758de73c482/inference.onnx"),
		processingFile("inference.yml", 2035, "8a6372d3269a6f112fe13a2da7952a84da6e112c10a3146cbb43de5bd01d19fa", "https://huggingface.co/PaddlePaddle/SLANet_plus_onnx/resolve/7dbe640e127602bf506815e822c09758de73c482/inference.yml"),
	),
	processingModel(DenoiseID, "GTCRN", "tool", "eeba5e9636e7e0aad93b25fad17471a9646d2640",
		processingFile("gtcrn_simple.onnx", 535638, "e77603ac0c23dac3227dd2d7135b3a585cbee2679048aecfa886657d3ae1b534", "https://huggingface.co/OpenVoiceOS-Model-Exports/gtcrn/resolve/eeba5e9636e7e0aad93b25fad17471a9646d2640/gtcrn_simple.onnx"),
	),
	processingModel(SegmentsID, "Silero VAD", "tool", "3f0e26baba5e8e1eb1ac97ad7e33a472f2316688",
		processingFile("silero_vad.onnx", 2327524, "1a153a22f4509e292a94e67d6f9b85e8deb25b4988682b7e174c65279d8788e3", "https://huggingface.co/Arm/silero-vad-fp32-onnx/resolve/3f0e26baba5e8e1eb1ac97ad7e33a472f2316688/silero_vad.onnx"),
		processingFile("silero_vad.onnx.license", 1076, "51c19c8be941a3fb00ccf58f0bf9053de9f7237a0b37327896eabad32dffe873", "https://huggingface.co/Arm/silero-vad-fp32-onnx/resolve/3f0e26baba5e8e1eb1ac97ad7e33a472f2316688/silero_vad.onnx.license"),
	),
	processingModel(CutoutID, "SAM 2.1 Hiera Tiny INT8", "tool", "b9034919d2d898944252ac8984061e0efa48ed21",
		processingFile("vision_encoder_int8.onnx", 440423, "d848e08b747ba44ee59b31246988528d5ecc67d1e1c0a2f5c08395c86d92176f", "https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/b9034919d2d898944252ac8984061e0efa48ed21/onnx/vision_encoder_int8.onnx"),
		processingFile("vision_encoder_int8.onnx_data", 52573088, "4359d45f8aafcbc69f945e714af7fb06b74b24c753b5af86b6a230ecd0e737bc", "https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/b9034919d2d898944252ac8984061e0efa48ed21/onnx/vision_encoder_int8.onnx_data"),
		processingFile("prompt_encoder_mask_decoder_int8.onnx", 289885, "e53727dc441a3c8716dd4a606d5bbf920e33e7545d1a6ff843c9fb804c7d19b6", "https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/b9034919d2d898944252ac8984061e0efa48ed21/onnx/prompt_encoder_mask_decoder_int8.onnx"),
		processingFile("prompt_encoder_mask_decoder_int8.onnx_data", 8662016, "fdb3179a32388267a944a416c0f992c77a138b69a4bfd94f0bbf7089430d7489", "https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/b9034919d2d898944252ac8984061e0efa48ed21/onnx/prompt_encoder_mask_decoder_int8.onnx_data"),
		processingFile("config.json", 5814, "9813c595dfbbe73c6b40ed269a2d6252915f538b8cdef5955f48c79716414cce", "https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/b9034919d2d898944252ac8984061e0efa48ed21/config.json"),
		processingFile("preprocessor_config.json", 749, "240c886b428d36b63bbb51b0c17ad4d2668d83ba851a04f09880a2b93f0b7349", "https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/b9034919d2d898944252ac8984061e0efa48ed21/preprocessor_config.json"),
		processingFile("processor_config.json", 932, "17756f63e17f4e6a8af56dc28dabbddfa23401384b5b2e56367dc1c468db57a5", "https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/b9034919d2d898944252ac8984061e0efa48ed21/processor_config.json"),
	),
	processingModel(LayoutID, "PP-DocLayoutV3", "tool", "46bbdf188bb0a772c08aed74882ce7e51a8f1ea6",
		processingFile("inference.onnx", 130502049, "45bf71750b00739a41fc209f132eb104a4d6b5bb29483c9078164d8b87cf28ba", "https://huggingface.co/PaddlePaddle/PP-DocLayoutV3_onnx/resolve/46bbdf188bb0a772c08aed74882ce7e51a8f1ea6/inference.onnx"),
		processingFile("inference.yml", 1482, "506fcfac13b3b546ae40d7886b44126420f392adb694e3f8bb6a6286a1f90fdc", "https://huggingface.co/PaddlePaddle/PP-DocLayoutV3_onnx/resolve/46bbdf188bb0a772c08aed74882ce7e51a8f1ea6/inference.yml"),
	),
	processingModel(UnwarpID, "UVDoc", "tool", "3bcf535371727d11e783101f79a504c68848aae3",
		processingFile("inference.onnx", 31684150, "54cab30dc2cf347b4f3d6971c833b1c3d84f5ef17280f1f6d15796bff20e63d6", "https://huggingface.co/PaddlePaddle/UVDoc_onnx/resolve/3bcf535371727d11e783101f79a504c68848aae3/inference.onnx"),
		processingFile("inference.yml", 330, "be83d537b358f3ff87740e77e14a83ee9e9a7bb215c33d091b69e8bd5904fe39", "https://huggingface.co/PaddlePaddle/UVDoc_onnx/resolve/3bcf535371727d11e783101f79a504c68848aae3/inference.yml"),
	),
	processingModel(DepthID, "Depth Anything V2 Small INT8", "tool", "4472b7362082ad9968fee890ca0f1e5aca36b93d",
		processingFile("model_int8.onnx", 27258801, "01aa7a23de3f4a0ee1a2bb9997e6918104c85a9f95dea46d27b9b3fb0c6b9001", "https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_int8.onnx"),
		processingFile("config.json", 38, "3aee5b9bc4f711ee885c2526d871f0c8c6c8c4b26b8e04253d0167f6a83264f5", "https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/config.json"),
		processingFile("preprocessor_config.json", 461, "03576db3c13dd0471fdf5f5e1428befcb95de063fe699879150b293dc9e0a2c6", "https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/preprocessor_config.json"),
	),
	processingModel(EmbedID, "SigLIP 2 Base 224 INT8", "tool", "dedd1e35000301332db9d8d769b3c0f9d5af72ad",
		processingFile("text_model_int8.onnx", 283438275, "3a0603d3a00c05a80a6ded4743c16aaac7b1e62cdcc7e362e7ce418659b96400", "https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/resolve/dedd1e35000301332db9d8d769b3c0f9d5af72ad/onnx/text_model_int8.onnx"),
		processingFile("vision_model_int8.onnx", 94553333, "0dd31785a2713f1113ef2272472165c69d580473dae38d7b47568ac587795e70", "https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/resolve/dedd1e35000301332db9d8d769b3c0f9d5af72ad/onnx/vision_model_int8.onnx"),
		processingFile("config.json", 435, "e43a9f7692d3819886a82cb2097048258d444f123c67d37ec825f9345b019cf2", "https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/resolve/dedd1e35000301332db9d8d769b3c0f9d5af72ad/config.json"),
		processingFile("preprocessor_config.json", 394, "9b36b57ebaf20f09bf4c22100ccc21877ea6bfe5aead0c00c59f8af8ccefacfc", "https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/resolve/dedd1e35000301332db9d8d769b3c0f9d5af72ad/preprocessor_config.json"),
		processingFile("tokenizer.json", 34363039, "cb9140fae3ac5122c972d37adf83e1248471a38147ad76f8215c8872c6fd8322", "https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/resolve/dedd1e35000301332db9d8d769b3c0f9d5af72ad/tokenizer.json"),
		processingFile("tokenizer_config.json", 47240, "7c3a247599e741bceba1a3fe0285aea88d1044dc1fad2caa1e48cdd9fd25f630", "https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/resolve/dedd1e35000301332db9d8d769b3c0f9d5af72ad/tokenizer_config.json"),
		processingFile("special_tokens_map.json", 636, "baec30ea10906f16adb8c18af7a34023002c1746542612b8b41c9f09e1351351", "https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/resolve/dedd1e35000301332db9d8d769b3c0f9d5af72ad/special_tokens_map.json"),
		processingFile("tokenizer.model", 4241003, "61a7b147390c64585d6c3543dd6fc636906c9af3865a5548f27f31aee1d4c8e2", "https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/resolve/dedd1e35000301332db9d8d769b3c0f9d5af72ad/tokenizer.model"),
	),
	{ID: RerankID, Name: "Qwen3 Reranker 0.6B Q8_0", Role: "rerank", Revision: "a02f48bb4f057028298c21fa033da2b30d7742d5", SHA256: "22c9979ce4fbcdc5acdc310c6641c32797eff1aa980b8f7a2db8a8ea23429a48", Bytes: 639153184, Filename: "qwen3-reranker-0.6b-q8_0.gguf", URL: "https://huggingface.co/ggml-org/Qwen3-Reranker-0.6B-Q8_0-GGUF/resolve/a02f48bb4f057028298c21fa033da2b30d7742d5/qwen3-reranker-0.6b-q8_0.gguf"},
}

// ToolModel resolves a fixed SDK action without accepting a path or model from an App.
func ToolModel(method string) (string, bool) {
	switch method {
	case "local.orient":
		return OrientID, true
	case "local.table":
		return TableID, true
	case "local.denoise":
		return DenoiseID, true
	case "local.segments":
		return SegmentsID, true
	case "local.cutout":
		return CutoutID, true
	case "local.layout":
		return LayoutID, true
	case "local.unwarp":
		return UnwarpID, true
	case "local.depth":
		return DepthID, true
	case "local.embed":
		return EmbedID, true
	case "local.rerank":
		return RerankID, true
	}
	return "", false
}
