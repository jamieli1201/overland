// The transparent layer: route line, place names and the marker. The same drawing goes on every export.
import { project, ecef, clamp, lerp, smooth, R } from './geo.js';
import { Arrow, MARKERS, SIZES } from './arrow.js';

export const COLORS = { blue: '#2f7df6', white: '#ffffff', red: '#e5383b', green: '#1fae6b' };
let arrow, scratch;
const pad = (w, h) => { if (!scratch) scratch = document.createElement('canvas').getContext('2d'); const c = scratch.canvas; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } else scratch.clearRect(0, 0, w, h); return scratch; };

export function drawOverlay(g, fl, f, cam, W, H, o) {
  arrow ||= new Arrow();
  const s = fl.progress(f), N = fl.N, last = s * (N - 1), n = Math.floor(last), here = fl.at(s);
  const color = COLORS[o.color] || o.color, t = f / fl.fps;
  const start = smooth(t / 0.45), size0 = SIZES[o.size] || SIZES.small, mark = MARKERS.find((m) => m.id === o.marker) || MARKERS[0];

  // Project the travelled part of the route.
  const pts = [];
  const push = (p, lng, lat, h, roofs) => { const q = project(cam, p); pts.push(q[2] > cam.range * 0.03 ? { x: q[0] * W, y: q[1] * H, z: q[2], v: seen(fl, cam, lng, lat, h, q[2], roofs) } : null); };
  for (let i = 0; i <= n; i++) push(fl.pts[i], fl.lng[i], fl.lat[i], fl.h[i], fl.city[i]);
  push(ecef(...here), ...here, fl.city[n]);
  // Ignore specks that flip between hidden and visible.
  for (let i = 1; i < pts.length - 1; i++) if (pts[i] && pts[i - 1] && pts[i + 1] && pts[i - 1].v === pts[i + 1].v) pts[i].v = pts[i - 1].v;

  if (mark.gap) shorten(pts, mark.gap * size0 * H);
  const w0 = H * 0.0062, width = (z) => w0 * clamp((cam.range / z) ** 0.75, 0.42, 1.7);
  const stroke = (c, keep, extra, style) => {
    c.strokeStyle = style; c.lineCap = c.lineJoin = 'round';
    let a = null;
    for (const p of pts) {
      if (!p || (a && a.v !== keep && p.v !== keep)) { a = p; continue; }
      if (a) {
        if (Math.hypot(p.x - a.x, p.y - a.y) < 1.2 && p !== pts.at(-1)) continue;
        const m = 200;
        if (a.v === keep && Math.max(a.x, p.x) > -m && Math.min(a.x, p.x) < W + m && Math.max(a.y, p.y) > -m && Math.min(a.y, p.y) < H + m) {
          c.lineWidth = width((a.z + p.z) / 2) * extra[0] + extra[1]; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(p.x, p.y); c.stroke();
        }
      }
      a = p;
    }
  };
  if (n > 0) {
    const white = color === COLORS.white, layer = (alpha, fn) => { const c = pad(W, H); fn(c); g.globalAlpha = alpha; g.drawImage(c.canvas, 0, 0); g.globalAlpha = 1; };
    layer(0.3, (c) => stroke(c, false, [0.9, 0], color)); // behind a mountain
    layer(0.16, (c) => stroke(c, true, [1, H * 0.0085], '#000'));
    layer(0.26, (c) => stroke(c, true, [1, H * 0.0045], '#000'));
    if (!white) stroke(g, true, [1, H * 0.0026], '#fff');
    stroke(g, true, [1, 0], color);
    if (mark.trail) comet(g, pts, width, H, color);
  }

  // Place names stand on a thin pole. They arrive with the arrow; the overview shows them all.
  const names = [];
  for (const [i, p] of fl.stops.entries()) {
    if (!o.names || !p.name) continue;
    const gap = clamp((fl.wide ? 0.4 : 0.16), 0.02, 1);
    const a = i === 0 ? start : fl.wide ? smooth((t - 0.15 - i * 0.12) / 0.45) : smooth((s - (p.s - gap)) / (gap * 0.45));
    if (a <= 0.003) continue;
    const q = project(cam, p.pos);
    if (q[2] <= cam.range * 0.03) continue;
    names.push({ p, a, x: q[0] * W, y: q[1] * H, z: q[2] });
  }
  names.sort((a, b) => b.z - a.z);
  const size = H * 0.0305, pole = H * (0.055 + size0);
  const me = project(cam, ecef(...here));
  for (const { p, a, x, y } of names) {
    // Names step up to make room when the arrow is on top of them.
    const close = smooth(1.35 - Math.hypot(x - me[0] * W, y - me[1] * H) / (H * 0.11));
    const top = y - pole * lerp(0.75, 1, a) * lerp(0.72, 1.12, close), r = H * 0.0058;
    g.globalAlpha = a;
    g.lineCap = 'butt';
    g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = H * 0.0042; g.beginPath(); g.moveTo(x, y); g.lineTo(x, top); g.stroke();
    g.strokeStyle = '#fff'; g.lineWidth = H * 0.0019; g.beginPath(); g.moveTo(x, y); g.lineTo(x, top); g.stroke();
    g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.arc(x, y, r * 1.75, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, r * 1.4, 0, 7); g.fill();
    g.fillStyle = color === '#ffffff' ? '#1b1d21' : color; g.beginPath(); g.arc(x, y, r * 0.85, 0, 7); g.fill();
    g.font = `600 ${size}px Inter, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.save(); g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = H * 0.012; g.shadowOffsetY = H * 0.0015; g.fillStyle = '#fff';
    g.fillText(p.name, x, top - H * 0.011); g.shadowBlur = H * 0.004; g.fillText(p.name, x, top - H * 0.011); g.restore();
    g.globalAlpha = 1;
  }

  // The arrow rides just above the smoothed ground.
  const hd = fl.heading[f], ahead = fl.heading[Math.min(fl.frames, f + 6)] - fl.heading[Math.max(0, f - 6)];
  const box = arrow.draw(cam, { lng: here[0], lat: here[1], pos: ecef(...here) }, W, H, { heading: hd, bank: clamp((ahead / 12) * fl.fps * 0.0035, -0.35, 0.35), color, marker: mark.id, size: size0 * lerp(0.6, 1, start) });
  if (box) { g.globalAlpha = start; g.drawImage(arrow.canvas, box.x, box.y); g.globalAlpha = 1; }
}

// The light trail: the last stretch of the line warms up to white as it reaches the front.
export function comet(g, pts, width, H, color) {
  const span = H * 0.24, rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)), tail = [];
  let run = 0;
  for (let i = pts.length - 1; i > 0 && run < span; i--) { const a = pts[i], b = pts[i - 1]; if (!a || !b) break; tail.push([a, b, 1 - run / span]); run += Math.hypot(a.x - b.x, a.y - b.y); }
  g.lineCap = 'round';
  for (const [a, b, k] of tail.reverse()) if (a.v) { const t = k * k; g.strokeStyle = `rgb(${rgb.map((c) => Math.round(c + (255 - c) * t)).join()})`; g.lineWidth = width(a.z) * (1 + 0.12 * t); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
}
// Pulls the end of the line back so it doesn't show through a hollow marker.
export function shorten(pts, px) {
  while (px > 0 && pts.length > 1) {
    const a = pts.at(-1), b = pts.at(-2);
    if (!a || !b) break;
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d > px) { const t = px / d; pts[pts.length - 1] = { ...a, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; break; }
    pts.pop(); px -= d;
  }
}

// Is this spot in view, or is there ground between it and the camera?
function seen(fl, cam, lng, lat, h, z, roofs) {
  const c = cam.from, tol = Math.max(18, cam.range * 0.0012) + roofs * 1.7;
  for (let i = 1; i <= 22; i++) {
    const u = (i / 22) ** 1.7, alt = lerp(h, c[2], u) - (z * z * u * (1 - u)) / (2 * R);
    if (alt > 8900) return true;
    if (fl.ground.at(lerp(lng, c[0], u), lerp(lat, c[1], u)) > alt + tol) return false;
  }
  return true;
}
