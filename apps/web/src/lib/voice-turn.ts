export type VoiceActivity = "waiting" | "speaking" | "pause";

// The recorder supplies 20 ms frames of mono 16 kHz PCM. A higher opening
// threshold rejects background noise, while a lower threshold keeps quiet
// syllables attached to the same turn.
export class VoiceTurn {
  activity: VoiceActivity = "waiting";
  start = 0;
  end = 0;
  finished = false;
  private elapsed = 0;
  private candidate = 0;
  private quiet = 0;
  private noise = 20;
  private baseline = Infinity;

  push(frame: Int16Array) {
    if (this.finished) return;
    const duration = frame.length / 16;
    this.elapsed += duration;
    let squares = 0;
    let mean = 0;
    for (const sample of frame) {
      squares += sample * sample;
      mean += sample;
    }
    const level = Math.sqrt(Math.max(0, squares / frame.length - (mean / frame.length) ** 2));
    if (this.elapsed <= 160) {
      this.baseline = Math.min(this.baseline, level);
      this.noise = Math.max(12, this.baseline);
      return;
    }
    const waiting = this.activity === "waiting";
    const threshold = waiting ? Math.max(43, this.noise * 2.6) : Math.max(30, this.noise * 1.65);
    if (waiting) {
      this.candidate = level >= threshold ? this.candidate + duration : Math.max(0, this.candidate - duration * 2);
      if (this.candidate >= 160) {
        this.start = Math.max(0, this.elapsed - this.candidate - 260);
        this.end = this.elapsed;
        this.activity = "speaking";
      } else if (level < threshold) {
        this.noise = Math.max(12, this.noise * .95 + level * .05);
      }
      this.finished = this.elapsed >= 24_000;
      return;
    }
    this.quiet = level >= threshold ? 0 : this.quiet + duration;
    if (this.quiet === 0) this.end = this.elapsed;
    this.activity = this.quiet >= 240 ? "pause" : "speaking";
    const silence = this.end - this.start < 950 ? 1260 : 1040;
    this.finished = this.quiet >= silence || this.elapsed - this.start >= 45_000;
  }
}
