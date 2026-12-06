const fields = {
  "sql.query": ["statement"],
  "sql.execute": ["statement"],
  "sql.transaction": ["statements"],
  "sql.migrate": ["steps"],
  "chat.attach": [],
  "ai.cancel": [],
  "ai.selectPetAction": ["prompt", "id"],
  "ai.generateLocal": ["prompt", "id", "expectedTarget"],
  "ai.generate": ["prompt", "id", "approved", "destination", "expectedTarget", "role"],
  "ui.confirm": [],
  "ui.toast": [],
  "web.readPage": [],
  "files.open": [],
  "files.save": [],
  "speech.speak": [],
  "speech.read": [],
  "speech.setAutoplay": [],
  "speech.autoplay": [],
  "speech.record": [],
  "images.generatePixel": [],
  "images.recognize": [],
  "images.generate": [],
  "speech.transcribe": [],
  "images.extractText": [],
  "images.removeBackground": [],
  "speech.stop": [],
} as const;

// This encoder is shared by every privileged forwarding caller. App-controlled
// objects may never add aliases of the host's operation or generation fields.
export function browserAppRequest(
  generation: number,
  method: string,
  params: Record<string, unknown>,
) {
  if (typeof method !== "string" || !Object.hasOwn(fields, method))
    throw new Error("Unsupported app operation");
  if (!params || typeof params !== "object" || Array.isArray(params))
    throw new Error("Invalid app request parameters");
  const allowed: readonly string[] = fields[method as keyof typeof fields];
  for (const key of Object.keys(params)) {
    if (!allowed.includes(key))
      throw new Error("Unexpected app request parameter: " + key);
  }
  return { ...params, generation, method };
}
