// Normalized paths and a seeded layout let the same artwork scale from a
// small selector to a print. The preview is a separate, transparent layer.
export function drawCameraEffect(
  c: CanvasRenderingContext2D, effect: string, width: number, height: number, shot: number, time: number,
) {
  if (!effect || effect === "none") return;
  const tau = 2 * Math.PI, {sin, cos} = Math;
  const unit = Math.min(width, height);
  const w = width / unit, h = height / unit;
  let seed = 7319 + 83 * shot;
  const random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
  const mix = (a: number, b: number) => a + random() * (b - a);
  const circle = (x: number, y: number, r: number) => {
    c.beginPath(); c.arc(x, y, r, 0, tau); c.fill();
  };
  function glow(x: number, y: number, r: number, color: string) {
    const bloom = c.createRadialGradient(x, y, 0, x, y, r);
    bloom.addColorStop(0, color);
    bloom.addColorStop(1, color.slice(0, 7) + "00");
    c.fillStyle = bloom;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  function glint(x: number, y: number, s: number, color: string) {
    c.save(); c.translate(x, y); c.scale(s * 0.76, s);
    c.fillStyle = color; c.beginPath(); c.moveTo(0, -1);
    for (let k = 0; k < 4; k++) {
      c.quadraticCurveTo(0.09, -0.09, 1, 0);
      c.rotate(tau / 4);
    }
    c.fill(); c.restore();
  }
  function petal() {
    const glass = c.createLinearGradient(-0.9, -1, 0.75, 0.65);
    glass.addColorStop(0, "#ffffff"); glass.addColorStop(0.48, "#ffcee0"); glass.addColorStop(1, "#fa6995");
    c.fillStyle = glass; c.beginPath(); c.moveTo(0, 1);
    c.bezierCurveTo(-1, 0.45, -1, -1, -0.19, -1); c.lineTo(0.05, -0.72);
    c.lineTo(0.23, -1); c.bezierCurveTo(1.08, -0.85, 0.83, 0.45, 0, 1); c.fill();
    c.strokeStyle = "#fff6ecac"; c.lineWidth = 0.055; c.stroke();
  }
  function heart() {
    const enamel = c.createRadialGradient(-0.36, -0.58, 0.01, 0, 0, 1.12);
    enamel.addColorStop(0, "#fff4fa"); enamel.addColorStop(0.23, "#ff9dc3");
    enamel.addColorStop(0.68, "#ff365d"); enamel.addColorStop(0.9, "#c00b51"); enamel.addColorStop(1, "#ff92a6");
    c.fillStyle = enamel; c.beginPath(); c.moveTo(0, 0.94);
    c.bezierCurveTo(-2.13, -0.52, -0.55, -1.43, 0, -0.55);
    c.bezierCurveTo(0.55, -1.43, 2.13, -0.52, 0, 0.94); c.fill();
    c.lineWidth = 0.072; c.strokeStyle = "#fff8f1"; c.stroke();
    glint(-0.46, -0.45, 0.22, "#ffffff");
  }
  function bubble() {
    const rim = c.createRadialGradient(0, 0, 0.5, 0, 0, 1);
    rim.addColorStop(0, "#e5fbff0a"); rim.addColorStop(0.72, "#bdedff42");
    rim.addColorStop(0.92, "#ffbcf390"); rim.addColorStop(1, "#ffffffea");
    c.fillStyle = rim; circle(0, 0, 1);
    c.lineWidth = 0.086;
    for (const [angle, color] of [[0.35, "#a4fff4"], [1.23, "#fff49f"], [3.7, "#ffffff"]] as const) {
      c.strokeStyle = color; c.beginPath(); c.arc(0, 0, 0.86, angle, angle + 0.68); c.stroke();
    }
    c.fillStyle = "white"; circle(-0.43, -0.54, 0.11); circle(-0.16, -0.67, 0.056);
  }
  c.save(); c.scale(unit, unit);
  c.lineCap = "round";
  if (effect === "film") {
    const sweep = 0.06 * sin(time * 1.3 + shot);
    glow(-0.05, h * 0.83, 0.71 + sweep, "#ff4511ee");
    glow(0, h * 0.74, 0.32, "#ffdd74dc");
    glow(w, 0, 0.53, "#f43b88b0");
    c.fillStyle = "#fffadc90";
    for (let i = 0; i < 85; i++) circle(random() * w, (random() * h + time * 0.04) % h, mix(0.0008, 0.0037));
    c.fillStyle = "#fff9c999";
    for (const x of [0.022, w - 0.04]) {
      c.fillRect(x, h * 0.08, 0.002, h * 0.84);
      for (let i = 0; i < 9; i++) c.fillRect(x, h * (0.09 + i / 10), 0.018, h * 0.037);
    }
    c.restore(); return;
  }
  if (effect === "rainbow") {
    const prism = c.createLinearGradient(0, 0, w, h);
    ["#ec76ff6b", "#56cdff4a", "#ffffff03", "#ffffff00", "#ff9ac340", "#fff59771"].forEach((v, i) => prism.addColorStop(i / 5, v));
    c.fillStyle = prism; c.fillRect(0, 0, w, h);
    for (let side = 0; side < 2; side++) {
      c.save();
      if (side) { c.translate(w, h); c.rotate(Math.PI); }
      const ribbon = c.createLinearGradient(0, 0, 0.34, 0.34);
      ["#ffa6a000", "#ff737686", "#ffdc8ec7", "#fff3a880", "#97ffcba8", "#8ddfffab", "#bb8ef991", "#ffa6ff00"]
        .forEach((v, i) => ribbon.addColorStop(i / 7, v));
      c.translate(0.055 * sin(time + side + shot), 0);
      c.fillStyle = ribbon; c.fillRect(-0.1, 0, w + 0.2, h);
      c.restore();
    }
  }
  const glowColor: Record<string, string> = {
    sakura: "#ff588667", hearts: "#f3316964", bubbles: "#6dc6ff61", snow: "#88baff7d", sparkle: "#ffe37c64",
  };
  if (glowColor[effect]) {
    glow(0, h, 0.55, glowColor[effect]); glow(w, 0, 0.47, glowColor[effect]);
  }
  const count = effect === "sakura" ? 26 : effect === "hearts" ? 15 : effect === "bubbles" ? 14 : effect === "confetti" ? 52 : effect === "snow" ? 65 : 24;
  for (let i = 0; i < count; i++) {
    const phase = random() * tau, sway = phase + time * (0.64 + random());
    const rising = effect === "hearts" || effect === "bubbles";
    const floating = effect === "sparkle" || effect === "rainbow";
    const speed = mix(0.053, 0.136) * (effect === "confetti" ? 1.62 : 1);
    const side = mix(0.014, 0.187) + 0.027 * cos(sway);
    let x = i % 2 ? w * side : w * (1 - side);
    let y = (random() + time * speed) % 1 * (h + 0.18) - 0.09;
    if (rising) y = h - y;
    if (i % 5 === 3) {
      x = w * mix(0.16, 0.84);
      y = h * (i % 2 ? 0.95 : 0.05) + sin(sway) * 0.048;
    } else if (floating) y = random() * h + 0.035 * sin(sway);
    const size = mix(0.013, 0.042);
    c.save(); c.translate(x, y); c.globalAlpha = mix(0.65, 1);
    if (floating || i % 7 === 4) {
      const s = (0.75 + 0.38 * sin(sway * 2)) * size * (floating ? 1.65 : 0.75);
      glow(0, 0, s * 2.2, "#ffd773c9");
      glint(0, 0, s, "#fffde7");
      if (size > 0.03) glint(s * 0.72, -s * 0.69, s * 0.31, "#fffbe0");
    } else if (effect === "sakura") {
      c.rotate(sway * 1.1); c.scale(size * (0.76 + 0.43 * cos(sway)), size); petal();
    } else if (effect === "hearts") {
      c.rotate(sin(sway) * 0.42); c.scale(size * 1.43, size * 1.43); heart();
    } else if (effect === "bubbles") {
      c.scale(size * 1.88, size * 1.88); bubble();
    } else if (effect === "confetti") {
      c.fillStyle = ["#ff517d", "#fbe177", "#67f5e4", "#ffb0d9", "#b7adff"][i % 5];
      c.rotate(sway * 3); c.fillRect(-size * 0.65, -size * 0.27, size * 1.3, size * 0.54 * cos(sway * 3));
    } else if (effect === "snow") {
      c.fillStyle = "white";
      if (i % 8 !== 0) circle(0, 0, size * 0.22);
      else {
        c.rotate(sway); c.strokeStyle = "#f4ffff"; c.lineWidth = 0.003;
        for (let j = 0; j < 6; j++) {
          c.beginPath(); c.moveTo(0, 0); c.lineTo(0, size);
          c.moveTo(-size / 4, size * 0.48); c.lineTo(0, size * 0.78); c.lineTo(size / 4, size * 0.48);
          c.stroke(); c.rotate(tau / 6);
        }
      }
    }
    c.restore();
  }
  c.restore();
}

export function animateCameraEffect(
  canvas: HTMLCanvasElement, effect: string, shot: number, source?: HTMLVideoElement | HTMLCanvasElement | null,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  const width = source instanceof HTMLVideoElement ? source.videoWidth : source?.width;
  const height = source instanceof HTMLVideoElement ? source.videoHeight : source?.height;
  const scale = Math.min(1, 1024 / Math.max(width || 960, height || 640));
  canvas.width = Math.round((width || 960) * scale);
  canvas.height = Math.round((height || 640) * scale);
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  let frame = 0, start = -1, last = -100;
  function paint(now: number) {
    if (start < 0) start = now;
    if (now - last >= 1000 / 25) {
      last = now;
      ctx!.clearRect(0, 0, canvas.width, canvas.height);
      drawCameraEffect(ctx!, effect, canvas.width, canvas.height, shot, (now - start) / 1000);
    }
    if (!reduced?.matches && canvas.isConnected) frame = requestAnimationFrame(paint);
  }
  paint(performance.now());
  return () => cancelAnimationFrame(frame);
}
