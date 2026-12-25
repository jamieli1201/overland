import { Trip } from '../src/route.js'; import { plan } from '../src/flight.js'; import { World } from '../src/world.js'; import { drawOverlay } from '../src/overlay.js'; import { lookAt } from '../src/geo.js';
window.setup = async (o) => {
  const t = new Trip(); window.trip = t;
  for (const [n, x, y] of o.stops) t.append(x, y, { name: n, typed: true });
  while (t.busy) await new Promise((r) => setTimeout(r, 30));
  const fl = (window.fl = await plan(t, o)); window.w = new World(); window.o = o;
  return { L: fl.L, range: fl.range, z: fl.ground.z, frames: fl.frames, pts: t.full().line.length };
};
window.shot = async (f, W, H, bg = true) => {
  let c = document.querySelector('canvas#c') || document.body.appendChild(Object.assign(document.createElement('canvas'), { id: 'c' })); c.width = W; c.height = H;
  const g = c.getContext('2d'), cam = fl.camera(f), T = [performance.now()];
  if (bg) { w.size(W, H); const l = await w.settle(cam); T.push(performance.now()); w.render(cam, l); g.drawImage(w.canvas, 0, 0); window.nt = l.length; }
  T.push(performance.now()); drawOverlay(g, fl, f, cam, W, H, { color: o.color || 'blue', names: true }); T.push(performance.now());
  return { tiles: window.nt, ms: T.slice(1).map((v, i) => Math.round(v - T[i])), alt: cam.from[2], range: cam.range };
};
