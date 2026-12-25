import { Arrow, MARKERS, SIZES } from '../src/arrow.js'; import { comet, shorten } from '../src/overlay.js'; import { lookAt, ecef, enu, project } from '../src/geo.js';
// Draws every marker at the head of a route, at the size it has in the video, on one sheet.
window.sheet = async ({ ground, cols = 4, cw = 480, ch = 300, zoom = 1.5, color = '#2f7df6', size = 'small', ids, W = 1920, H = 1080 }) => {
  const list = ids ? ids.map((i) => MARKERS.find((m) => m.id === i)) : MARKERS, rows = Math.ceil(list.length / cols), a = new Arrow();
  const bg = new Image(); bg.src = ground; await bg.decode(); await Promise.all([document.fonts.load('600 20px Inter'), document.fonts.load('500 20px Inter')]);
  const c = document.body.appendChild(document.createElement('canvas')), bar = 52, gap = 14; c.width = cols * cw + (cols + 1) * gap; c.height = rows * (ch + bar) + (rows + 1) * gap;
  const g = c.getContext('2d'); g.fillStyle = '#0f1114'; g.fillRect(0, 0, c.width, c.height);
  const hh = H * zoom, ww = W * zoom, d = 40000, p = 29 * Math.PI / 180, cam = lookAt([90, 29 - (d * Math.cos(p)) / 110850, 4000 + d * Math.sin(p)], [90, 29, 4000], 35, W / H);
  // a gently winding road that arrives heading up and to the right
  const road = Array.from({ length: 90 }, (_, i) => { const t = i / 89, k = (1 - t) * 9.5; return [90 + (-k * 0.62 + Math.sin(k * 0.9) * 0.55) / 97.5, 29 + (-k * 0.8 + Math.sin(k * 0.55) * 0.35 * (1 - t)) / 110.85, 4000]; });
  const pts = road.map((r) => { const q = project(cam, ecef(...r)); return [q[0] * ww, q[1] * hh]; }), end = pts.at(-1), b2 = road.at(-6), e2 = road.at(-1);
  const heading = Math.atan2((e2[0] - b2[0]) * 97.5, (e2[1] - b2[1]) * 110.85) * 57.2958;
  list.forEach((m, i) => {
    const x = gap + (i % cols) * (cw + gap), y = gap + Math.floor(i / cols) * (ch + bar + gap), ox = x + cw * 0.56 - end[0], oy = y + ch * 0.47 - end[1];
    g.save(); g.beginPath(); g.roundRect(x, y, cw, ch + bar, 12); g.clip(); g.fillStyle = '#17191d'; g.fillRect(x, y, cw, ch + bar); g.beginPath(); g.rect(x, y, cw, ch); g.clip();
    g.drawImage(bg, 420, 250, cw * 1.25, ch * 1.25, x, y, cw, ch);
    const P = pts.map((q) => ({ x: q[0] + ox, y: q[1] + oy, z: 1, v: true })); if (m.gap) shorten(P, m.gap * SIZES[size] * hh);
    const w0 = hh * 0.0062, line = (w, s, al = 1) => { g.globalAlpha = al; g.lineWidth = w; g.strokeStyle = s; g.lineCap = g.lineJoin = 'round'; g.beginPath(); P.forEach((q, k) => g[k ? 'lineTo' : 'moveTo'](q.x, q.y)); g.stroke(); g.globalAlpha = 1; };
    line(w0 + hh * 0.0085, '#000', 0.16); line(w0 + hh * 0.0045, '#000', 0.26); if (color !== '#ffffff') line(w0 + hh * 0.0026, '#fff'); line(w0, color);
    if (m.trail) comet(g, P, () => w0, hh, color);
    const box = a.draw(cam, { lng: 90, lat: 29, pos: ecef(...road.at(-1)) }, ww, hh, { marker: m.id, heading, color, size: SIZES[size] });
    g.drawImage(a.canvas, box.x + ox, box.y + oy); g.restore();
    g.fillStyle = '#fff'; g.font = '600 24px Inter'; g.textBaseline = 'middle'; g.fillText(String(MARKERS.indexOf(m) + 1), x + 16, y + ch + bar / 2 + 1);
    g.fillStyle = '#b9c0cb'; g.font = '500 20px Inter'; g.fillText(m.name, x + 58, y + ch + bar / 2 + 1);
  });
  return [c.width, c.height];
};
