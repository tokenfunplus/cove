export const localFileTools = {
  "whisper-small-int8": {
    title: "Transcribe audio",
    accept: ".wav,.m4a,.mp3,.aac,.aiff,.caf,.flac",
    limit: 16 * 1024 * 1024,
    hint: "Choose a recording up to five minutes and 16 MiB, or record with your microphone.",
  },
  "pp-ocrv6-small": {
    title: "Extract text",
    accept: ".png,.jpg,.jpeg,.pdf",
    limit: 4 * 1024 * 1024,
    hint: "Choose an image or PDF up to 4 MiB. Review the recognized text before using it.",
  },
  "birefnet-lite": {
    title: "Remove background",
    accept: ".png,.jpg,.jpeg",
    limit: 4 * 1024 * 1024,
    hint: "Choose a PNG or JPEG up to 4 MiB. The result is a transparent PNG up to 2,048 pixels per side.",
  },
} as const;

export type LocalFileTool = keyof typeof localFileTools;

export function isLocalFileTool(id: string): id is LocalFileTool {
  return Object.hasOwn(localFileTools, id);
}

export const browserFileTools = {
  "speech.transcribe": "whisper-small-int8",
  "images.extractText": "pp-ocrv6-small",
  "images.removeBackground": "birefnet-lite",
} as const satisfies Record<string, LocalFileTool>;

export type BrowserFileTool = keyof typeof browserFileTools;
export function isBrowserFileTool(method: string): method is BrowserFileTool {
  return Object.hasOwn(browserFileTools, method);
}
