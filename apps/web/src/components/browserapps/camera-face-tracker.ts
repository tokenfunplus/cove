import type { FacePose } from "./camera-face-detect";

type Track = FacePose & { slot: number; started: number; last: number; vx: number; vy: number };
const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));

function distance(track: Track, face: FacePose, now: number) {
  const t = Math.min(120, now-track.last);
  const x = face.x-track.x-track.vx*t, y = face.y-track.y-track.vy*t;
  return Math.hypot(x,y) / Math.max(track.span, face.span) + Math.abs(Math.log(face.span/track.span))*.75;
}

// Two short-lived paths, associated by position and velocity alone.
export function createFaceTracker() {
  let tracks: Track[] = [];
  function update(poses: FacePose[], now: number) {
    tracks = tracks.filter(t => now - t.last < 340);
    const faces = poses.slice().sort((a,b) => a.x-b.x);
    const insert = (face: FacePose, slot: number) => {
      tracks = tracks.filter(t => t.slot !== slot);
      tracks.push({...face, started: now, last: now, vx: 0, vy: 0, slot});
    };
    function follow(track: Track, face: FacePose) {
      const dt = Math.max(16, now-track.last);
      const dx = face.x-track.x, dy = face.y-track.y;
      const alpha = Math.min(.91, .41 + Math.hypot(dx,dy)/track.span);
      const v = track.span / 200;
      track.vx = .45*track.vx + .55*clamp(dx/dt, v);
      track.vy = .45*track.vy + .55*clamp(dy/dt, v);
      track.x += dx*alpha;
      track.y += dy*alpha;
      track.span += (face.span-track.span)*.44;
      track.angle += (face.angle-track.angle)*.57;
      track.yaw += (face.yaw-track.yaw)*.4;
      track.smile += (face.smile-track.smile)*.36;
      track.last = now;
    }
    // Once both are visible, anchor the two choices to screen left and
    // screen right, even if the first person originally entered from the right.
    if (faces.length === 2) {
      faces.forEach((face,slot) => {
        const track = tracks.find(t => t.slot === slot);
        if (track && distance(track, face, now) < 1.35) follow(track,face);
        else insert(face,slot);
      });
    } else if (faces.length) {
      const face = faces[0];
      const track = tracks.sort((a,b) => distance(a,face,now)-distance(b,face,now))[0];
      if (track && distance(track,face,now) < 1.6) {
        // Keep the pair's positions through a brief occlusion, then use the solo slot.
        if (tracks.length === 1) track.slot = 0;
        follow(track,face);
      } else {
        tracks = [];
        insert(face, 0);
      }
    }
  }
  function visible(now: number, reduced = false) {
    return tracks.filter(t => now-t.last < 340).map(t => {
      const elapsed = now-t.last, prediction = Math.min(70,elapsed);
      const alpha = Math.max(0, Math.min(1, (now-t.started)/105, (340-elapsed)/170));
      return {x: t.x + t.vx*prediction, y: t.y + t.vy*prediction, span: t.span,
        angle: t.angle, yaw: t.yaw, smile: t.smile, slot: t.slot, motion: clamp(t.vx*220/t.span, 1),
        opacity: reduced ? Number(elapsed < 225) : alpha, fresh: elapsed < 165};
    });
  }
  return {update, visible};
}
