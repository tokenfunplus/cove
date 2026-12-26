// Each passage has a private, freshly decoded buffer. Keep its original frame
// count so playback timing, cancellation and the output meter work as usual.
export function bitcrushSpeech(buffer: AudioBuffer, strength = 0): void {
  if (!strength) return;
  const {sampleRate, numberOfChannels} = buffer;
  // Scale the quantizer to the passage peak so quiet voices retain detail.
  // One shared range preserves the balance across channels.
  let peak = 0;
  for (let ch = 0; ch < numberOfChannels; ch++) {
    const samples = buffer.getChannelData(ch);
    for (let i = 0; i < samples.length; i++) {
      if (!Number.isFinite(samples[i])) samples[i] = 0;
      peak = Math.max(peak, Math.abs(samples[i]));
    }
  }
  if (!peak) return;

  const steps = Math.round(2 ** (6.5 - 4.5 * strength));
  const clock = Math.min(1, 21000 * 0.23 ** strength / sampleRate);
  const wet = strength * (1.18 - 0.32 * strength);
  const drive = 1 + 1.85 * strength;
  const pole = (hz: number) => 1 - Math.exp(-2 * Math.PI * hz / sampleRate);
  const bass = pole(65 + 140 * strength);
  const mids = pole(1450);
  const edge = pole(10500 - 2300 * strength);
  for (let ch = 0; ch < numberOfChannels; ch++) {
    const samples = buffer.getChannelData(ch);
    let low = 0, body = 0, phase = 1, held = 0, smoothed = 0;
    for (let i = 0; i < samples.length; i++) {
      const dry = samples[i];
      low += bass * (dry - low);
      body += mids * (dry - body);
      if (phase >= 1) {
        phase -= 1;
        const filtered = dry - low + 0.44 * (dry - body);
        const driven = Math.tanh(filtered * drive / peak);
        held = Math.round(driven * steps) / steps * peak * 1.5 / drive;
      }
      phase += clock;
      // Smooth the held samples and retain some clean speech for consonants.
      smoothed += edge * (held - smoothed);
      const mixed = dry + wet * (smoothed - dry);
      const level = Math.abs(mixed);
      samples[i] = level <= 0.82 ? mixed
        : Math.sign(mixed) * (0.82 + 0.14 * Math.tanh((level - 0.82) / 0.14));
    }
  }
}
