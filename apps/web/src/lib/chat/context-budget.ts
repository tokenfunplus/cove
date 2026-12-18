export function tokens(text: string) {
  let count = 0;
  for (const c of text) count += c.codePointAt(0)! < 128 ? 1 : 4;
  return Math.ceil(count / 4);
}

export function rates(providerId: string, modelId: string) {
  try {
    const raw = JSON.parse(
      localStorage.getItem("cove:model-pricing:" + JSON.stringify([providerId, modelId])) ?? "null",
    );
    if (Array.isArray(raw) && raw.length === 2)
      return raw.map((v) =>
        typeof v === "string" && v.trim() && Number.isFinite(+v) && +v >= 0 && +v <= 1e6
          ? +v
          : undefined,
      );
  } catch {
    /* Storage is optional. */
  }
  return [];
}

export type Part = { role: string; content: string };
export type Mode = "short" | "pin" | "skip";
export function condense(messages: Part[], modes: Mode[], body: string) {
  const parts = messages.flatMap(({ role, content }, i) => {
    if (modes[i] === "skip") return [];
    const chars = Array.from(content);
    const brief =
      modes[i] !== "pin" && chars.length > 360
        ? chars.slice(0, 220).join("") + "\n[…]\n" + chars.slice(-100).join("")
        : content;
    return [(role === "user" ? "Question" : "Answer") + "\n" + brief];
  });
  return parts.length
    ? "Earlier conversation excerpts\n\n" + parts.join("\n\n") + "\n\nCurrent question\n" + body
    : body;
}
