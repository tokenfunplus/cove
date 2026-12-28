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

const exportTypes = new Map([
  [".jpg", "image/jpeg"], [".jpeg", "image/jpeg"], [".png", "image/png"],
  [".pdf", "application/pdf"], [".zip", "application/zip"],
  [".mp4", "video/mp4"], [".webm", "video/webm"],
]);
export const mediaExportFormats = Object.freeze([...new Set(exportTypes.values())]);

function mediaType(name: string) {
  return exportTypes.get(name.slice(name.lastIndexOf(".")).toLowerCase());
}

// Match the paired phone's container checks. Never decode App video in the host.
function validVideo(bytes: Uint8Array, type: string) {
  if (bytes.length < 20) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (type === "video/mp4") {
    const size = view.getUint32(0);
    const brand = String.fromCharCode(...bytes.subarray(8, 12));
    if (size < 16 || size % 4 || size > bytes.length - 8 || view.getUint32(4) !== 0x66747970 ||
        !/^(isom|iso[2-9]|mp4[12]|avc1|M4V |dash)$/.test(brand)) return false;
    // Walk top-level boxes only. Recorders can place moov before or after mdat.
    let movie = false, media = false;
    for (let pos = size; pos < bytes.length;) {
      const remaining = bytes.length - pos;
      if (remaining < 8) return false;
      const box = view.getUint32(pos + 4);
      let length = view.getUint32(pos) || remaining, header = 8;
      if (length === 1) {
        // Extended box sizes must fit within the export limit.
        if (remaining < 16 || view.getUint32(pos + 8)) return false;
        length = view.getUint32(pos + 12);
        header = 16;
      }
      if (length < header || length > remaining) return false;
      if (box === 0x6d6f6f76 && length > header) movie = true;
      if (box === 0x6d646174 && length > header) media = true;
      pos += length;
    }
    return movie && media;
  }
  if (view.getUint32(0) !== 0x1a45dfa3) return false;
  // EBML IDs keep their width marker. Sizes drop it and can use a wider encoding.
  let pos = 4;
  function readVint(limit: number, id = false) {
    if (pos >= limit || !bytes[pos]) return -1;
    const width = Math.clz32(bytes[pos]) - 23;
    if ((id && width > 4) || pos + width > limit) return -1;
    const mask = 255 >> width;
    let value = bytes[pos++] & (id ? 255 : mask);
    let unknown = !id && value === mask;
    for (let i = 1; i < width; i++) {
      unknown = unknown && bytes[pos] === 255;
      value = value * 256 + bytes[pos++];
    }
    return unknown ? Infinity : value;
  }
  const size = readVint(bytes.length);
  const end = pos + size;
  if (size < 0 || size > 512 || end > bytes.length - 5) return false;
  let webm = false;
  while (pos < end) {
    const id = readVint(end, true);
    const length = readVint(end);
    if (id < 0 || length < 0 || length > end - pos) return false;
    if (id === 0x4282) {
      if (webm || length !== 4 || view.getUint32(pos) !== 0x7765626d) return false;
      webm = true;
    }
    pos += length;
  }
  if (!webm || view.getUint32(pos) !== 0x18538067) return false;
  pos += 4;
  const segment = readVint(bytes.length);
  return pos < bytes.length && segment > 0 && (segment === Infinity || segment <= bytes.length - pos);
}

// The host downloads these bytes only after review. Never navigate to an
// App-supplied URL or render an untrusted PDF/archive in the parent page.
export function parseMediaExport(name: unknown, dataUrl: unknown): ReviewedExport {
  const normalized = typeof name === "string" ? name.normalize("NFKC").toLowerCase() : "";
  const type = mediaType(normalized);
  if (typeof name !== "string" || !type || mediaType(name) !== type || new TextEncoder().encode(name).length > 180 ||
      /^[. ]|[\\/:\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(normalized))
    throw new Error("Choose a plain JPEG, PNG, ZIP, PDF, MP4 or WebM filename.");
  const archive = type === "application/zip";
  const limit = archive ? 96 * 1048576 + 20480 : 32 * 1048576;
  const prefix = "data:" + type + ";base64,";
  if (typeof dataUrl !== "string" || !dataUrl.startsWith(prefix) ||
      dataUrl.length - prefix.length > Math.ceil(limit/3)*4)
    throw new Error("Use a matching media format within the export size limit.");
  const body = dataUrl.slice(prefix.length);
  // Match the phone's padded, whitespace-free base64 for new video exports.
  if (type.startsWith("video/") && (body.length % 4 || /[^a-zA-Z0-9+/=]/.test(body)))
    throw new Error("Invalid media encoding.");
  let binary;
  try {binary = atob(body);}
  catch {throw new Error("Invalid media encoding.");}
  if (!binary || binary.length > limit) throw new Error("Invalid media size.");
  const bytes = new Uint8Array(binary.length);
  for (let i=0;i<bytes.length;i++) bytes[i] = binary.charCodeAt(i);
  const valid = archive ? validArchive(bytes) :
    type.startsWith("video/") ? validVideo(bytes, type) :
    type === "application/pdf" ? binary.startsWith("%PDF-") :
    type === "image/png" ? binary.startsWith("\x89PNG\r\n\x1a\n") : binary.startsWith("\xff\xd8\xff");
  if (!valid) throw new Error("This file does not match the selected media format.");
  return {method: "media.export",name,file:new Blob([bytes], {type})};
}
