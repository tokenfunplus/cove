import { VoiceTurn, type VoiceActivity } from "./voice-turn";

const sampleRate = 16_000;
const recordingLimitMs = 299_000;
const minimumPeak = 33; // About -60 dBFS.
const targetPeak = 2600;
const meterThresholds = [33, 100, 320, 1000, 3200];

export function canRecordMicrophone() {
  return typeof AudioContext === "function" && typeof AudioWorkletNode === "function" &&
    Boolean(navigator.mediaDevices?.getUserMedia);
}

function waveFile(chunks: ArrayBuffer[], bytes: number, peak: number): File {
  const gain = Math.min(8, targetPeak / peak);
  if (gain > 1) {
    for (const chunk of chunks) {
      const samples = new Int16Array(chunk);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.round(samples[i] * gain);
    }
  }
  const header = new DataView(new ArrayBuffer(44));
  const label = (offset: number, text: string) => {
    Array.from(text).forEach((letter, index) => header.setUint8(offset + index, letter.charCodeAt(0)));
  };
  label(0, "RIFF");
  header.setUint32(4, 36 + bytes, true);
  label(8, "WAVEfmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  label(36, "data");
  header.setUint32(40, bytes, true);
  return new File([header.buffer, ...chunks], "recording.wav", {type: "audio/wav"});
}

export type MicrophoneRecording = {file: Promise<File | null>; stop: () => void};

export async function recordMicrophone(signal: AbortSignal, onLevel?: (level: number) => void, onActivity?: (activity: VoiceActivity) => void): Promise<MicrophoneRecording> {
  signal.throwIfAborted();
  const audio = new AudioContext();
  let stream: MediaStream | undefined;
  const close = () => {
    stream?.getTracks().forEach(track => track.stop());
    if (audio.state !== "closed") void audio.close().catch(() => {});
  };
  signal.addEventListener("abort", close, {once: true});
  try {
    const resumed = audio.resume();
    // Observe a rejected resume even if the browser is still asking for the microphone.
    void resumed.catch(() => {});
    stream = await navigator.mediaDevices.getUserMedia({audio: {deviceId: {ideal: "default"}, channelCount: 1}});
    signal.throwIfAborted();
    await audio.audioWorklet.addModule("/assets/cove-microphone-worklet.js");
    await resumed;
    signal.throwIfAborted();
    if (audio.sampleRate < sampleRate) throw new Error("This browser cannot provide the microphone sample rate.");

    const input = audio.createMediaStreamSource(stream);
    const capture = new AudioWorkletNode(audio, "cove-microphone", {channelCount: 1, channelCountMode: "explicit"});
    const chunks: ArrayBuffer[] = [];
    let bytes = 0;
    let peak = 0;
    let lastLevel = 0;
    const turn = onActivity && new VoiceTurn();
    const frame = new Int16Array(320);
    let frameLength = 0;
    let done = false;
    let finish!: (file: File | null) => void;
    let flushTimer: number | undefined;
    const file = new Promise<File | null>(resolve => { finish = resolve; });
    function end(cancelled = false) {
      if (done) return;
      done = true;
      window.clearTimeout(limitTimer);
      window.clearTimeout(flushTimer);
      signal.removeEventListener("abort", aborted);
      capture.port.close();
      close();
      if (cancelled || peak < minimumPeak || turn?.activity === "waiting") {
        finish(null);
        return;
      }
      if (turn) {
        const first = turn.start * 16;
        const last = Math.min(bytes / 2, (turn.end + 320) * 16);
        const speech: ArrayBuffer[] = [];
        let offset = 0;
        let speechPeak = 0;
        for (const chunk of chunks) {
          const length = chunk.byteLength / 2;
          if (offset + length > first && offset < last) {
            const part = chunk.slice(Math.max(0, first - offset) * 2, Math.min(length, last - offset) * 2);
            speech.push(part);
            for (const sample of new Int16Array(part)) speechPeak = Math.max(speechPeak, Math.abs(sample));
          }
          offset += length;
        }
        finish(last > first && speechPeak >= minimumPeak ? waveFile(speech, (last - first) * 2, speechPeak) : null);
      } else finish(waveFile(chunks, bytes, peak));
    }
    const aborted = () => end(true);
    function stop() {
      if (done || flushTimer !== undefined || signal.aborted) return;
      capture.port.postMessage("flush");
      flushTimer = window.setTimeout(() => end(), 1000);
    }
    const limitTimer = window.setTimeout(stop, turn ? 70_000 : recordingLimitMs);
    signal.removeEventListener("abort", close);
    signal.addEventListener("abort", aborted, {once: true});
    capture.port.onmessage = ({data}) => {
      if (data === "end") {
        end();
      } else if (data instanceof Int16Array && data.buffer instanceof ArrayBuffer && bytes < sampleRate * 2 * 300) {
        chunks.push(data.buffer);
        bytes += data.byteLength;
        let squares = 0;
        for (const sample of data) {
          peak = Math.max(peak, Math.abs(sample));
          squares += sample * sample;
          if (turn && !turn.finished) {
            frame[frameLength++] = sample;
            if (frameLength === frame.length) {
              frameLength = 0;
              const before = turn.activity;
              turn.push(frame);
              if (turn.activity !== before) onActivity?.(turn.activity);
              if (turn.finished) stop();
            }
          }
        }
        if (onLevel && data.length) {
          const rms = Math.sqrt(squares / data.length);
          const level = meterThresholds.filter(threshold => rms >= threshold).length;
          if (level !== lastLevel) {
            lastLevel = level;
            onLevel(level);
          }
        }
      }
    };
    capture.onprocessorerror = () => end(true);
    stream.getAudioTracks().forEach(track => track.addEventListener("ended", stop, {once: true}));
    capture.connect(audio.destination);
    input.connect(capture);
    return {file, stop};
  } catch (error) {
    close();
    throw error;
  } finally {
    signal.removeEventListener("abort", close);
  }
}
