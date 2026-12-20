// All paths use 100 units per eye spacing. Keep the drawing self-contained
// so the editor can render the same pose at print resolution.
export function drawFaceArt(
  c: CanvasRenderingContext2D,
  face: {x: number; y: number; span: number; angle: number; yaw: number; smile: number; motion: number; gap?: number},
  mask: number, time: number, slot: number, reduced = false,
) {
  if (!(mask & 15) || !(face.span > 0)) return;
  const {sin, cos, min, max, abs} = Math;
  const {x, y, span, angle, yaw, smile} = face;
  const cat = mask & 1, bunny = mask & 2, blush = mask & 4, glasses = mask & 8;
  const accent = slot ? "#ad9eff" : "#ff7e9a", ruby = slot ? "#7151b8" : "#bb2550";
  const pearl = "#fffcf2", shadow = "#4f172d50";
  const clock = (reduced ? 0 : time) + slot * 2.17;
  const speed = reduced ? 0 : face.motion;
  const light = sin(clock * 1.84) + yaw * 1.8;
  const clamp = (n: number, low: number, high: number) => max(low, min(high, n));
  // gap is the horizontal distance between eye midpoints divided by the sum of their spans.
  const gap = clamp(face.gap ?? 1.2, .74, 1.2);
  const close = clamp((1.2 - gap) / .39, 0, 1);
  type Ink = string | CanvasGradient;
  function gradient(g: CanvasGradient, colors: string[]) {
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
    return g;
  }
  function silk(x: number, y: number, endX: number, endY: number, ...colors: string[]) {
    return gradient(c.createLinearGradient(x, y, endX, endY), colors);
  }
  function glow(x: number, y: number, r: number, ...colors: string[]) {
    return gradient(c.createRadialGradient(x, y, 0, x, y, r), colors);
  }
  function path(d: string | Path2D, fill?: Ink, stroke?: Ink, width = 1) {
    const p = typeof d === "string" ? new Path2D(d) : d;
    if (fill) { c.fillStyle = fill; c.fill(p); }
    if (stroke) { c.lineWidth = width; c.strokeStyle = stroke; c.stroke(p); }
    return p;
  }
  function oval(x: number, y: number, rx: number, ry: number, ink: Ink, turn = 0) {
    c.fillStyle = ink;
    c.beginPath(); c.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2); c.fill();
  }
  function shine(x: number, y: number, size: number) {
    c.save(); c.translate(x, y); c.scale(size * .78, size);
    oval(0, 0, 1.6, 1.6, glow(0, 0, 1.6, "#fffaccc9", "#fff3bc00"));
    path("M0 -1 Q.08 -.08 1 0 Q.08 .08 0 1 Q-.08 .08 -1 0 Q-.08 -.08 0 -1", "white");
    c.restore();
  }
  function sticker(p: Path2D, ink: Ink) {
    c.save(); c.translate(0, 2.3);
    path(p, shadow, shadow, 6);
    c.restore();
    path(p, pearl, pearl, 4.6);
    path(p, ink, "#b77c6a", 1.15);
  }
  function bow(tilt: number) {
    c.save(); c.rotate(tilt);
    const ribbon = silk(0, -14, 0, 14, ruby, accent, "#ffeffa", accent, ruby);
    const tail = silk(0, 0, 0, 20, ruby, accent, "#fff1f5", accent);
    for (const side of [-1, 1]) {
      c.save(); c.scale(side, 1);
      path("M1 2 Q6 9 4 20 L11 17 L18 20 Q15 10 5 1Z", tail, ruby, 1.2);
      c.restore();
    }
    for (const side of [-1, 1]) {
      c.save(); c.scale(side, 1);
      const wing = new Path2D("M2 -5 Q23 -20 27 -11 Q32 0 26 11 Q21 17 1 5Z");
      path(wing, ribbon, pearl, 3.6);
      path(wing, ribbon, ruby, 1.6);
      path("M3 2 Q20 -8 22 -3 Q14 -3 6 4Z", ruby);
      path("M9 5 Q20 11 24 7 M16 -9 L20 -10", undefined, "#fff6ebdc", 1.8);
      c.restore();
    }
    path("M0 9 C-20 -2 -7 -13 0 -6 C7 -13 20 -2 0 9Z",
      glow(-3, -5, 15, "#fffbd3", "#ffcf63", "#be5a27", "#ffe788"), "#fff3be", 1.5);
    shine(-4, -4, 4.4);
    c.restore();
  }
  function kitten() {
    const shell = new Path2D("M-50 -18 C-43 -37 -3 -91 17 -94 C36 -97 47 -31 42 12 Q40 31 24 22 Q-4 3 -41 -3 Q-56 -5 -50 -18Z");
    sticker(shell, glow(-8, -63, 99, "#fff", "#fffdf5", "#ffe7c6", "#db9069", "#fff3ca"));
    path("M-38 -17 C-26 -36 1 -75 15 -75 Q29 -74 29 -6 Q28 6 20 0 Q-5 -14 -34 -12 Q-42 -12 -38 -17Z",
      silk(4, -75, 17, -3, "#c55264", "#ff8c9f", "#ffb5bc", "#fff1df"), "#de917c", 1.6);
    path("M-29 -26 Q-9 -57 9 -66 Q-3 -54 -10 -35Z", "#ffe5cf7a");
    path("M-23 -12 Q-23 -19 -13 -19 L-17 -27 Q-3 -25 5 -16 Q7 -25 14 -26 Q13 -14 23 -7 L18 -7 L25 4 Q6 -6 -23 -12Z",
      silk(0, -23, 0, 2, "#fffdf7", "#ffddb8"), "#fff9eb", 1);
    path("M-36 -45 Q-12 -82 13 -88 M32 -60 Q38 -41 37 -29", undefined, "#ffffffed", 3.5);
    oval(17, -84, 5.3, 2.8, "white", .23);
    oval(27, -71, 1.8, 3.5, "white", -.4);
    path("M-39 -8 Q-9 -3 1 5", undefined, "#fff6e6", 2.7);
  }
  function rabbit() {
    const shell = new Path2D("M-22 -2 C-33 -42 -34 -151 0 -157 C42 -164 35 -44 23 -1 Q21 11 10 8 Q-1 4 -13 7 Q-20 8 -22 -2Z");
    sticker(shell, silk(-31, -89, 32, -86, "#f6bfac", "#fff7ea", "white", "#fff5e3", "#e6a37f"));
    path("M-11 -9 C-17 -32 -23 -137 2 -138 C24 -138 18 -47 11 -9 Q6 -14 -11 -9Z",
      silk(-19, -100, 20, -101, "#d65a75", "#ff9bb1", "#ffbdc4", "#ff949e", "#c7526d"), "#efac96", 1.6);
    path("M-12 -28 C-16 -56 -20 -128 1 -134 Q-10 -125 -11 -76Z", "#b4376648");
    path("M-6 -80 Q-2 -121 4 -112 Q11 -98 4 -62 Q0 -46 -6 -80Z", "#fff4de47");
    path("M-24 -92 Q-22 -144 1 -151 M16 -142 Q23 -131 24 -117", undefined, "#fff", 4.8);
    path("M26 -95 Q26 -64 21 -39 M-15 -7 Q-3 -13 14 -5", undefined, "#fffaf4", 2.4);
    oval(1, -125, 5.2, 2.8, "#ffe8e9b3", -.74);
    oval(-19, -126, 2.4, 5.1, "white", .23);
  }
  function ear(side: number, outer: boolean, long: boolean) {
    const phase = clock * 2.75 + (outer ? .9 : 0);
    const flick = Math.pow(max(0, cos(phase * .67)), 10) * sin(phase * 5);
    const sway = sin(phase) * .054 + sin(phase * 2.1) * .026 + flick * .135 - speed * side * .18;
    // Two people often lean into the same small space. Keep the nearer ears upright.
    const inward = outer ? 0 : close * clamp(side * sin(angle), 0, .48);
    const inset = outer ? 0 : close;
    const distance = long ? (cat ? 28 : 56 - inset * 16) : 80 - inset * 31;
    const rootX = side * (distance - inward * 37) - yaw * 34;
    // Project the tip onto the top of the frame after roll, sway and print scaling.
    const m = c.getTransform();
    const room = m.d > 0 ? (m.f + m.b * rootX) / m.d : 260;
    const rootY = long ? clamp(room * .44, 68, 101) : clamp(room * .46, 68, 87);
    const lean = long ? (outer ? .28 + clamp((246 - room) * .003, 0, .32) : .23 - .21 * inset) : .07 - .24 * inset;
    const turn = lean - inward * .66 + (1 - .55 * inset) * (sway - smile * .086);
    const slope = m.d > 0 ? side * m.b / m.d : 0;
    const rise = cos(turn) - slope * sin(turn), tilt = sin(turn) + slope * cos(turn);
    const space = room - rootY - 9 - abs(tilt) * 14 + (long ? 0 : tilt * 14);
    const bounce = 1 + .022 * sin(phase + .7) + .022 * smile;
    const stretch = clamp(space / max(1, (long ? 158 : 95) * rise), .42, bounce);
    const width = (1 - inset * .24) * (.62 + .38 * stretch) * (1 - yaw * side * .24);
    c.save(); c.translate(rootX, -rootY); c.scale(side, 1); c.rotate(turn);
    c.scale(width, stretch);
    if (long) rabbit(); else kitten();
    shine(long ? 21 : 29, long ? -107 : -53, 7 + 2.5 * sin(phase));
    c.restore();
    if (outer && (!long || !cat)) {
      c.save(); c.translate(rootX + side * 6, -rootY + 2);
      c.scale(side, 1); bow(.24 + sway * .49);
      c.restore();
    }
  }
  function cheek(side: number, outer: boolean) {
    const inset = outer ? 0 : close;
    const lift = (glasses ? 51 : 43) - smile * 5 + 3 * inset;
    c.save(); c.translate(side * (72 - 13 * inset) - yaw * 12, lift);
    c.scale(side * (1 - yaw * side * .43) * (1 - .18 * inset), 1);
    if (blush) {
      c.save(); c.rotate(-.13);
      c.scale(1.02 + smile * .16, .59 + smile * .04);
      oval(0, 0, 39, 39, glow(0, 0, 39, "#ff577caa", "#ff57778d", "#ff607654", "#ff809400"));
      c.restore();
      for (let i = -1; i <= 1; i++) {
        c.save(); c.translate(i * 9, -i * 1.5); c.rotate(.45);
        oval(0, 0, 2.35, 6.5, "#ff4365bb");
        oval(-.6, -1.5, 1.4, 4.7, "#fff8ebde");
        c.restore();
      }
      shine(-19, -3, 4.8 + smile * 2 + sin(clock * 2.8 + side) * 1.5);
      oval(-24, 4, 1.8, 1.8, pearl);
    }
    if (cat) {
      c.translate(17, 1 + 4 * inset);
      oval(-3, -4, 2.2, 2.2, pearl); oval(-7, 3, 1.7, 1.7, pearl); oval(-1, 6, 1.3, 1.3, pearl);
      // Tight portraits leave room only for the root freckles.
      c.globalAlpha *= clamp((.87 - inset) * 3, 0, 1);
      c.scale(.84 - inset * .65, 1 - .54 * inset);
      c.rotate(.06 * sin(clock * 3) - smile * .1);
      for (const whisker of ["M3 -5 Q18 -17 43 -19", "M8 1 Q33 -1 54 4", "M5 7 Q21 10 36 22"]) {
        const p = path(whisker, undefined, "#6921326e", 5.7);
        path(p, undefined, "#fff9e8", 3.5);
      }
    }
    c.restore();
  }
  function sunglasses() {
    const frame = new Path2D("M9 -15 C19 -31 73 -40 108 -35 Q117 -34 115 -25 L110 -6 C106 17 90 35 60 36 C27 38 12 19 8 -3 Q6 -11 9 -15Z");
    const lens = new Path2D("M17 -11 C25 -24 75 -32 97 -27 Q105 -24 101 -9 C97 13 83 27 59 28 Q26 30 17 3 Q14 -6 17 -11Z");
    const gold = silk(0, -16, 0, 1, "#7b3424", "#fff5b5", "#e08848", "#fff3bf", "#ae622e");
    const bridge = "M-12 -5 Q0 -14 12 -5";
    path(bridge, undefined, "#4d1f2a", 11); path(bridge, undefined, gold, 8);
    for (const side of [-1, 1]) {
      c.save(); c.scale(side, 1);
      const outer = side === (slot ? 1 : -1);
      const width = (.96 - close * .12) * (1 - side * yaw * .22);
      const limit = (gap * 100 - 10) / 108;
      c.translate(8, 0); c.scale(outer ? width : min(limit, width), .96 - close * .12 - side * yaw * .09); c.translate(-8, 0);
      c.save(); c.translate(0, 4); path(frame, shadow, shadow, 3.5); c.restore();
      path(frame, silk(64, -38, 64, 35, ruby, accent, ruby, "#311830", "#170f25", ruby, accent), "#321426", 2.4);
      path(lens, silk(55, -30, 58, 31, "#110e22", slot ? "#17193d" : "#261325", "#3c2c4e", slot ? "#7863a3" : "#995870"),
        silk(45, -30, 66, 32, "#ffdcb6", ruby, "#321426", "#ffb778"), 2);
      c.save(); c.clip(lens);
      path("M12 -35 H108 V-19 Q79 6 16 5Z", silk(20, -33, 29, 6, "#ffefe444", "#a8ccff0d", "#ffe4fa46"));
      path("M16 14 Q52 33 108 6 V40 H10Z", "#ffa7ac23");
      c.translate(55 + side * (14 * light - 9), 0); c.scale(side, 1);
      path("M-29 -37 H-11 L-48 38 H-66Z M-5 -37 H1 L-36 38 H-42Z", silk(0, -31, 0, 20, "#fff8e8b0", "#ffeaf249", "#fff9e700"));
      c.restore();
      path("M17 -20 Q46 -34 92 -33 M40 31 Q64 38 88 25", undefined, "#fff9d9c4", 1.9);
      oval(108, -26, 3.1, 2, "#fff9be", -.16);
      oval(106, -19, 1.9, 1.6, "#ffdd90");
      if (side === (slot ? -1 : 1)) shine(94 + light * 6, -32, 10 + sin(clock * 3) * 2);
      c.restore();
    }
  }
  c.save(); c.translate(x, y); c.rotate(angle); c.scale(span / 100, span / 100);
  c.lineCap = c.lineJoin = "round";
  for (const side of [-1, 1]) {
    // Neighbours share a narrow gap. Face the longer whiskers and bow outwards.
    const outer = side === (slot ? 1 : -1);
    if (bunny) ear(side, outer, true);
    if (cat) ear(side, outer, false);
    if (cat || blush) cheek(side, outer);
  }
  if (glasses) sunglasses();
  c.restore();
}
