import type { AppReference } from "@cove/api-contract";

// These frozen Inkproof releases expect their original, wrapped thumbnail in content.
// Only the matching sandbox receives this projection of the saved selection.
export function inlineSnapshot(ref?: AppReference): AppReference["result"] | undefined {
  if (
    !ref?.result.items ||
    ref.publisher !== "cove" ||
    ref.app !== "inkproof" ||
    !["1.2.0", "1.3.0"].includes(ref.version)
  ) return ref?.result;

  const items = ref.result.items.map(item => {
    const { thumbnail, ...record } = item;
    if (!thumbnail) return item;
    const match = /^data:image\/(png|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(thumbnail);
    if (!match) return record;
    const format = match[1] === "webp" ? "WebP" : "PNG";
    const lines = match[2]!.match(/.{1,72}/g) ?? [];
    return { ...record, content: [record.content, `Image preview/1 (${format})`, ...lines].join("\n") };
  });
  return { items };
}
