class CoveMicrophone extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Int16Array(2048);
    this.length = 0;
    this.phase = 0;
    this.sum = 0;
    this.weight = 0;
    this.recording = true;
    this.port.onmessage = () => {
      this.recording = false;
      if (this.length) this.flush();
      this.port.postMessage("end");
    };
  }

  flush() {
    const samples = this.samples.slice(0, this.length);
    this.port.postMessage(samples, [samples.buffer]);
    this.length = 0;
  }

  process(inputs) {
    if (!this.recording) return false;
    for (const value of inputs[0]?.[0] ?? []) {
      const fraction = Math.min(1, (sampleRate - this.phase) / 16000);
      this.sum += value * fraction;
      this.weight += fraction;
      this.phase += 16000;
      if (this.phase >= sampleRate) {
        const sample = Math.max(-1, Math.min(1, this.sum / this.weight));
        this.samples[this.length++] = sample * (sample < 0 ? 32768 : 32767);
        if (this.length === this.samples.length) this.flush();
        this.phase -= sampleRate;
        this.weight = 1 - fraction;
        this.sum = value * this.weight;
      }
    }
    // Leave the output silent. The microphone should never play back live.
    return true;
  }
}

registerProcessor("cove-microphone", CoveMicrophone);
