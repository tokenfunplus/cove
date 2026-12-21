// Accept only the SDK's flat, uncompressed UTF-8 photo archives. Both indexes
// must name the same files at the same offsets without extra fields or links.
function validArchive(bytes: Uint8Array) {
  const end = bytes.length - 22;
  if (end <= 0 || end > 96 * 1048576 + 20480) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const short = (i: number) => view.getUint16(i, true), word = (i: number) => view.getUint32(i, true);
  const count = short(end + 10);
  let index = word(end + 16), start = 0;
  if (word(end) !== 0x06054b50 || word(end + 4) || short(end + 20) ||
      !count || count > 36 || short(end + 8) !== count || word(end + 12) + index !== end) return false;
  const seen = new Set(), decode = new TextDecoder("utf-8", {fatal:true});
  try {
    for (let i = 0; i < count; i++) {
      if (word(start) !== 0x04034b50 || short(start + 4) !== 20 || short(start + 6) !== 2048 ||
          short(start + 8) || short(start + 28) || word(index) !== 0x02014b50 ||
          short(index + 4) !== 20 || word(index + 30) || word(index + 34) || word(index + 38) ||
          word(index + 42) !== start) return false;
      for (let n = 4; n < 28; n++) if (bytes[start + n] !== bytes[index + n + 2]) return false;
      const len = short(start + 26), size = word(start + 18), data = start + 30 + len;
      if (!len || len > 180 || size < 8 || size > 32 * 1048576 || word(start + 22) !== size) return false;
      for (let n = 0; n < len; n++) if (bytes[start + 30 + n] !== bytes[index + 46 + n]) return false;
      const name = decode.decode(bytes.subarray(start + 30, data)).normalize("NFKC").toLowerCase();
      if (/^[. ]|[\\/:\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(name) || seen.has(name)) return false;
      if (name.endsWith(".png") ? word(data) !== 0x474e5089 || word(data + 4) !== 0x0a1a0a0d :
          !/\.jpe?g$/.test(name) || short(data) !== 0xd8ff || bytes[data + 2] !== 255) return false;
      seen.add(name);
      index += 46 + len;
      start = data + size;
    }
    return index === end && start === word(end + 16);
  } catch { return false; }
}

export type ReviewedExport = {method: "media.export"; name: string; file: Blob};

// The host downloads these bytes only after review. Never navigate to an
// App-supplied URL or render an untrusted PDF/archive in the parent page.
export function parseMediaExport(name: unknown, dataUrl: unknown): ReviewedExport {
  const normalized = typeof name === "string" && name.normalize("NFKC").toLowerCase();
  if (typeof name !== "string" || !normalized || new TextEncoder().encode(name).length > 180 ||
      /^[. ]|[\\/:\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(normalized) ||
      !/\.(png|jpe?g|zip|pdf)$/.test(normalized) || !/\.(png|jpe?g|zip|pdf)$/i.test(name))
    throw new Error("Choose a plain JPEG, PNG, ZIP or PDF filename.");
  const archive = normalized.endsWith(".zip");
  const type = archive ? "application/zip" : normalized.endsWith(".pdf") ? "application/pdf" :
    normalized.endsWith(".png") ? "image/png" : "image/jpeg";
  const limit = archive ? 96 * 1048576 + 20480 : 32 * 1048576;
  const prefix = "data:" + type + ";base64,";
  if (typeof dataUrl !== "string" || !dataUrl.startsWith(prefix) ||
      dataUrl.length - prefix.length > Math.ceil(limit/3)*4)
    throw new Error("Use a matching media format within the export size limit.");
  let binary;
  try {binary = atob(dataUrl.slice(prefix.length));}
  catch {throw new Error("Invalid media encoding.");}
  if (!binary || binary.length > limit) throw new Error("Invalid media size.");
  const bytes = new Uint8Array(binary.length);
  for (let i=0;i<bytes.length;i++) bytes[i] = binary.charCodeAt(i);
  const valid = archive ? validArchive(bytes) :
    type === "application/pdf" ? binary.startsWith("%PDF-") :
    type === "image/png" ? binary.startsWith("\x89PNG\r\n\x1a\n") : binary.startsWith("\xff\xd8\xff");
  if (!valid) throw new Error("This file does not match the selected media format.");
  return {method: "media.export",name,file:new Blob([bytes], {type})};
}
