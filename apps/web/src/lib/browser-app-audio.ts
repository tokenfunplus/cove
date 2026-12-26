export const AUDIO_ACCEPT = ".wav,.mp3,.m4a,.flac";
export const MAX_AUDIO_OPEN_BYTES = 64 * 1024 * 1024;
const maxSaveBytes = 128 * 1024 * 1024;
const audioTypes = new Map([
  ["wav", "audio/wav"], ["mp3", "audio/mpeg"], ["m4a", "audio/mp4"], ["flac", "audio/flac"]
]);

function plainName(name: unknown, limit: number): name is string {
  return typeof name === "string" && new TextEncoder().encode(name).length <= limit &&
    !/^[. ]|[\\/:\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(name.normalize("NFKC"));
}

function isWave(view: DataView) {
  return view.byteLength >= 44 && view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57415645;
}

// Check the container before handing the selected bytes to the App. Decoding
// and any further codec or duration restrictions belong to the App.
function matchesAudio(bytes: ArrayBuffer, mime: string) {
  const view = new DataView(bytes);
  const size = bytes.byteLength;
  if (size < 4) return false;
  switch (mime) {
    case "audio/wav":
      return isWave(view);
    case "audio/flac":
      return size > 42 && view.getUint32(0) === 0x664c6143 && (view.getUint32(4) & 0x7fffffff) === 34;
    case "audio/mp4": {
      const length = view.getUint32(0);
      return length >= 16 && length % 4 === 0 && length <= size - 8 &&
        view.getUint32(4) === 0x66747970 && /^(M4A |isom|iso[2-9]|mp4[12]|qt  )$/.test(
          String.fromCharCode(...new Uint8Array(bytes, 8, 4)));
    }
    case "audio/mpeg": {
      // An optional ID3v2 tag uses a four-byte synchsafe size.
      let pos = 0;
      if (view.getUint32(0) >>> 8 === 0x494433) {
        if (size < 10 || view.getUint32(6) & 0x80808080) return false;
        for (let i = 6; i < 10; i++) pos = pos * 128 + view.getUint8(i);
        pos += 10;
        // ID3v2.4 excludes the optional footer from the tag size. Its fields
        // mirror the header except for the reversed identifier ("3DI").
        if (view.getUint8(3) === 4 && (view.getUint8(5) & 0x10)) {
          if (pos + 10 > size || view.getUint32(pos) >>> 8 !== 0x334449) return false;
          for (let i = 3; i < 10; i++) {
            if (view.getUint8(pos + i) !== view.getUint8(i)) return false;
          }
          pos += 10;
        }
      }
      if (pos + 4 > size) return false;
      const header = view.getUint16(pos), info = view.getUint8(pos + 2);
      return (header & 0xffe6) === 0xffe2 && (header & 24) !== 8 &&
        (info & 0xf0) !== 0xf0 && (info & 12) !== 12;
    }
    default:
      return false;
  }
}

export async function readAudioFile(file: File) {
  const name = file.name;
  const mime = audioTypes.get(name.split(".").pop()!.toLowerCase());
  if (!plainName(name, 255) || !name.includes(".") || !mime)
    throw new Error("Choose a WAV, MP3, M4A or FLAC recording with a plain filename.");
  if (!file.size || file.size > MAX_AUDIO_OPEN_BYTES)
    throw new Error("Choose a nonempty recording up to 64 MiB.");
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== file.size || !matchesAudio(bytes, mime))
    throw new Error("The recording does not match its audio format.");
  return {name, mime, bytes};
}

// Only accept the canonical PCM header and complete, interleaved frames.
// The bridge already structured-cloned the buffer into the host's realm.
function isPCM16(bytes: ArrayBuffer) {
  const view = new DataView(bytes);
  if (!isWave(view)) return false;
  const word = (offset: number) => view.getUint32(offset, true);
  const short = (offset: number) => view.getUint16(offset, true);
  const channels = short(22), rate = word(24), stride = channels * 2;
  return word(4) === bytes.byteLength - 8 &&
    view.getUint32(12) === 0x666d7420 && word(16) === 16 && short(20) === 1 &&
    (channels === 1 || channels === 2) && rate >= 8000 && rate <= 96000 &&
    word(28) === rate * stride && short(32) === stride && short(34) === 16 &&
    view.getUint32(36) === 0x64617461 && word(40) === bytes.byteLength - 44 &&
    word(40) > 0 && word(40) % stride === 0;
}

// Describe the verified file, independently of any text supplied by the App.
export function describeWav(bytes: ArrayBuffer) {
  const view = new DataView(bytes);
  const channels = view.getUint16(22, true) === 1 ? "mono" : "stereo";
  const rate = view.getUint32(24, true);
  const size = bytes.byteLength < 10 * 1024 ? bytes.byteLength + " bytes" : (bytes.byteLength / 1048576).toFixed(2) + " MiB";
  return `16-bit PCM WAV · ${rate / 1000} kHz · ${channels} · ${size}`;
}

export function parseAudioSave(value: unknown) {
  if (!value || Object.getPrototypeOf(value) !== Object.prototype ||
      Object.keys(value).some(key => key !== "name" && key !== "bytes"))
    throw new Error("Provide a WAV filename and audio bytes.");
  const {name, bytes} = value as Record<string, unknown>;
  if (!plainName(name, 180) || !/\.wav$/i.test(name))
    throw new Error("Choose a plain WAV filename up to 180 UTF-8 bytes.");
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength <= 44 || bytes.byteLength > maxSaveBytes || !isPCM16(bytes))
    throw new Error("Provide a 16-bit PCM WAV up to 128 MiB with one or two channels at 8–96 kHz.");
  return {name, bytes};
}
