import { describe, expect, it, vi } from "vitest";
import { MAX_AUDIO_OPEN_BYTES, describeWav, parseAudioSave, readAudioFile } from "./browser-app-audio";

function wave(rate = 44100, channels = 2, length = channels * 4) {
  const bytes = new ArrayBuffer(44 + length);
  const view = new DataView(bytes);
  const put = (index: number, text: string) => new Uint8Array(bytes, index, text.length).set(new TextEncoder().encode(text));
  put(0, "RIFF");
  view.setUint32(4, bytes.byteLength - 8, true);
  put(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  put(36, "data");
  view.setUint32(40, length, true);
  return bytes;
}
function selected(name: string, bytes: ArrayBuffer) {
  return { name, size: bytes.byteLength, type: "", arrayBuffer: vi.fn(async () => bytes) } as unknown as File;
}

describe("original recording import", () => {
  it("returns the original bytes and derives the MIME type from checked file contents", async () => {
    const samples: [string, string, ArrayBuffer][] = [
      ["\u8bbf\u8c08.WAV", "audio/wav", wave()],
      ["one.flac", "audio/flac", Uint8Array.of(102,76,97,67,128,0,0,34,...Array(39).fill(0)).buffer],
      ["two.mp3", "audio/mpeg", Uint8Array.of(255,251,144,100,0).buffer],
      ["tag.mp3", "audio/mpeg", Uint8Array.of(73,68,51,4,0,0,0,0,0,1,0,255,251,144,100,0).buffer],
      ["voice.m4a", "audio/mp4", new TextEncoder().encode("\0\0\0\x10ftypM4A \0\0\0\0\0\0\0\x08mdat").buffer],
    ];
    for (const [name, mime, bytes] of samples) {
      const result = await readAudioFile(selected(name, bytes));
      expect(result).toEqual({ name, mime, bytes });
      expect(result.bytes).toBe(bytes);
    }
  });
  it("accepts ID3v2.4 with or without a matching footer and rejects broken footers", async () => {
    const title = [84,73,84,50,0,0,0,2,0,0,3,65]; // TIT2 frame with a one-character UTF-8 title.
    const tag = (flags: number) => [73,68,51,4,0,flags,0,0,0,title.length,...title];
    const footer = [51,68,73,4,0,16,0,0,0,title.length];
    const frame = [255,251,144,100,0];
    for (const [flags, tail] of [[0, []], [16, footer]] as const) {
      const bytes = Uint8Array.of(...tag(flags), ...tail, ...frame).buffer;
      expect((await readAudioFile(selected("song.mp3",bytes))).bytes).toBe(bytes);
    }
    const metadataOnly = Uint8Array.of(...tag(16),...footer).buffer;
    await expect(readAudioFile(selected("song.mp3",metadataOnly))).rejects.toThrow(/format/);
    for (const tail of [[], footer.slice(0,4), [0,...footer.slice(1)], [...footer.slice(0,9),2]]) {
      const bytes = Uint8Array.of(...tag(16),...tail,...frame).buffer;
      await expect(readAudioFile(selected("song.mp3",bytes))).rejects.toThrow(/format/);
    }
  });
  it("rejects paths, unsupported and oversized files before reading", async () => {
    for (const name of ["recording.exe", "../memo.wav", "a\\b.wav", "a\u202ewav.mp3", ".wav", "mp3", "a\uff0fb.wav"]) {
      const file = selected(name, wave());
      await expect(readAudioFile(file)).rejects.toThrow(/filename/);
      expect(file.arrayBuffer).not.toHaveBeenCalled();
    }
    for (const size of [0, MAX_AUDIO_OPEN_BYTES + 1]) {
      const file = Object.assign(selected("clip.wav", wave()), { size });
      await expect(readAudioFile(file)).rejects.toThrow(/64 MiB/);
      expect(file.arrayBuffer).not.toHaveBeenCalled();
    }
  });
  it("rejects renamed and truncated containers", async () => {
    for (const ext of ["wav","m4a","mp3","flac"]) {
      await expect(readAudioFile(selected("clip." + ext, new ArrayBuffer(13)))).rejects.toThrow(/format/);
    }
    await expect(readAudioFile(selected("clip.mp3", wave()))).rejects.toThrow(/format/);
  });
});

describe("WAV download review", () => {
  const name = "edited.wav";
  it("shows the rate, channel layout and size of the reviewed buffer", () => {
    expect(describeWav(wave())).toBe("16-bit PCM WAV · 44.1 kHz · stereo · 52 bytes");
    expect(describeWav(wave(16000, 1, 1048576))).toContain("16 kHz · mono · 1.00 MiB");
  });
  it("accepts complete 16-bit interleaved PCM, including both rate boundaries", () => {
    for (const channels of [1, 2]) for (const rate of [8000, 44100, 48000, 96000]) {
      const request = {name, bytes: wave(rate, channels)};
      expect(parseAudioSave(request)).toEqual(request);
    }
  });
  it("accepts only plain filenames and exact buffers", () => {
    for (const name of ["../file.wav", "x.wav.html", "a\u2067.wav", "x".repeat(177) + ".wav", ".hidden.wav"]) {
      expect(() => parseAudioSave({name, bytes: wave()})).toThrow(/filename/);
    }
    for (const bytes of [new Uint8Array(wave()), new SharedArrayBuffer(48), new Blob([wave()]), "data:audio/wav,"]) {
      expect(() => parseAudioSave({name, bytes})).toThrow(/PCM/);
    }
    expect(() => parseAudioSave({name, bytes: wave(), url: "extra"})).toThrow();
  });
  it("rejects inconsistent lengths, invalid rates, invalid headers and partial frames", () => {
    for (const bytes of [wave(7999), wave(96001), wave(48000, 3), wave(16000, 2, 6), wave(44100, 1, 0)]) {
      expect(() => parseAudioSave({name, bytes})).toThrow(/PCM/);
    }
    for (const offset of [0,4,8,12,16,20,22,28,32,34,36,40]) {
      const bytes = wave();
      new Uint8Array(bytes)[offset] ^= 1;
      expect(() => parseAudioSave({name, bytes})).toThrow(/PCM/);
    }
  });
});
