// The trip: points joined by legs. A leg follows roads, or keeps the shape you drew.
import { dist, lineLength, resample, gaussian } from './geo.js';
import { drive, nameOf } from './services.js';
import { snap } from './snap.js';

let uid = 1;
const wrap = (lng) => lng - 360 * Math.round(lng / 360); // the map repeats sideways; the Earth doesn't
export class Trip extends EventTarget {
  points = []; legs = []; roads = true; undoStack = [];
  changed() { this.dispatchEvent(new Event('change')); }
  say(text) { this.dispatchEvent(new CustomEvent('note', { detail: text })); }
  // A stretch that's still being worked out is saved without its line, so it gets worked out again when loaded.
  toJSON() { return { v: 2, roads: this.roads, points: this.points, legs: this.legs.map(({ busy, job, line, ...l }) => (busy ? l : { ...l, line })) }; }
  load(j) {
    this.points = j.points || []; this.legs = j.legs || []; this.roads = j.roads !== false;
    for (const p of this.points) uid = Math.max(uid, p.id + 1);
    this.legs.forEach((l, i) => { if (!l.line?.length) this.solve(i); });
    this.changed();
  }
  mark() { this.undoStack.push(JSON.stringify(this)); if (this.undoStack.length > 60) this.undoStack.shift(); }
  undo() { const s = this.undoStack.pop(); if (s) this.load(JSON.parse(s)); return !!s; }
  clear() { if (!this.points.length) return; this.mark(); this.points = []; this.legs = []; this.changed(); }

  point(lng, lat, o = {}) { return { id: uid++, lng, lat, name: '', show: true, typed: false, ...o }; }
  async autoname(p) { const n = await nameOf(p.lng, p.lat); if (n && !p.name && this.points.includes(p)) { p.name = n; this.changed(); } }

  // A click adds to the end. Points clicked along the way only shape the route.
  append(lng, lat, o = {}) {
    this.mark();
    const last = this.points.at(-1);
    if (last && !last.typed && this.points.length > 1) last.show = false;
    const p = this.point(wrap(lng), lat, o);
    this.points.push(p);
    if (last) { this.legs.push({ kind: this.roads ? 'road' : 'line' }); this.solve(this.legs.length - 1); }
    if (!p.name) this.autoname(p);
    this.changed();
    return p;
  }
  insert(i, lng, lat, o = {}) {
    this.mark();
    lng = wrap(lng);
    const p = this.point(lng, lat, { show: false, ...o }), old = this.legs[i - 1], kind = old?.kind === 'road' || this.roads ? 'road' : 'line';
    let two = [{ kind }, { kind }];
    if (old?.sketch && old.line?.length > 8) {
      // Pulling on a drawn stretch only changes the part near the pull; the rest keeps its shape.
      const { pts } = resample(old.line, 120);
      let k = 0, bd = Infinity;
      pts.forEach((q, j) => { const d = dist(q, [lng, lat]); if (d < bd) { bd = d; k = j; } });
      const at = [lng, lat], a = pts.slice(0, Math.max(1, k - 12)), b = pts.slice(Math.min(119, k + 12)), fine = { kind, mpp: o.mpp || old.mpp, wide: 1 };
      two = [{ ...fine, sketch: [...a, at] }, { ...fine, sketch: [at, ...b] }];
    }
    this.points.splice(i, 0, p); this.legs.splice(i - 1, 1, ...two);
    this.solve(i - 1); this.solve(i); this.changed();
    return p;
  }
  move(p, lng, lat, done = true) {
    lng = wrap(lng);
    p.lng = lng; p.lat = lat; delete p.raw;
    const i = this.points.indexOf(p);
    for (const k of [i - 1, i]) {
      const l = this.legs[k];
      if (!l) continue;
      l.kind = this.roads ? 'road' : 'line'; // a stretch that found no road gets another chance
      if (l.sketch) {
        // A nudge keeps the drawn shape. A big move starts that stretch over.
        const end = k === i ? l.sketch[0] : l.sketch.at(-1);
        if (dist(end, [lng, lat]) > lineLength(l.sketch) * 0.3) { delete l.sketch; delete l.fit; }
      }
      if (done) this.solve(k); else if (!l.sketch) { l.job = null; l.busy = false; l.line = [[this.points[k].lng, this.points[k].lat], [this.points[k + 1].lng, this.points[k + 1].lat]]; }
    }
    this.changed();
  }
  remove(p) {
    const i = this.points.indexOf(p);
    if (i < 0) return;
    this.mark();
    this.points.splice(i, 1);
    if (i === 0) { this.legs.shift(); if (this.points.length) this.points[0].show = true; }
    else if (i === this.points.length) { this.legs.pop(); const l = this.points.at(-1); if (l) l.show = true; }
    else { this.legs.splice(i - 1, 2, { kind: this.roads ? 'road' : 'line' }); this.solve(i - 1); }
    this.changed();
  }
  reorder(from, to) {
    if (from === to) return;
    this.mark();
    const [p] = this.points.splice(from, 1);
    this.points.splice(to, 0, p);
    this.legs = this.points.slice(1).map(() => ({ kind: this.roads ? 'road' : 'line' }));
    this.legs.forEach((_, i) => this.solve(i));
    this.changed();
  }
  // A freehand stroke. `near` says whether it started on the end of the route.
  draw(stroke, near, mpp) {
    if (stroke.length < 3 || lineLength(stroke) < 30) return;
    this.mark();
    const turns = stroke[0][0] - wrap(stroke[0][0]);
    if (turns) stroke = stroke.map(([x, y]) => [x - turns, y]);
    const a = stroke[0], b = stroke.at(-1), last = this.points.at(-1);
    if (last && !near) { if (this.points.length > 1 && !last.typed) last.show = false; this.points.push(this.point(a[0], a[1], { show: false })); this.legs.push({ kind: this.roads ? 'road' : 'line' }); this.solve(this.legs.length - 1); }
    if (!last) { const p = this.point(a[0], a[1]); this.points.push(p); this.autoname(p); }
    else if (near && this.points.length > 1 && !last.typed) last.show = false;
    const p = this.point(b[0], b[1]);
    this.points.push(p); this.autoname(p);
    this.legs.push({ kind: this.roads ? 'road' : 'line', sketch: tidy(stroke), mpp });
    this.solve(this.legs.length - 1);
    this.changed();
  }
  setRoads(on) { this.mark(); this.roads = on; if (this.legs.length) { this.legs.forEach((l, i) => { l.kind = on ? 'road' : 'line'; this.solve(i); }); } this.changed(); }

  async solve(i) {
    const leg = this.legs[i], a = this.points[i], b = this.points[i + 1];
    if (!leg || !a || !b) return;
    const from = [a.lng, a.lat], to = [b.lng, b.lat];
    const shape = leg.sketch ? [from, ...leg.sketch.slice(1, -1), to] : [from, to];
    leg.line = shape;
    if (leg.kind === 'line') { leg.busy = false; this.changed(); return; }
    if (leg.sketch) return this.fit(i, i + 1, leg.wide || 1);
    leg.busy = true;
    const job = (leg.job = Symbol()), direct = lineLength(shape);
    let r = null, failed = false;
    try { r = await drive([from, to]); } catch { failed = true; }
    if (leg.job !== job || !this.legs.includes(leg)) return;
    leg.busy = false;
    const far = r && Math.max(...r.off) > Math.max(3000, direct * 0.12);
    if (r && !far && r.line.length > 1) leg.line = r.line;
    else {
      leg.kind = 'line';
      this.say(failed ? 'The road service didn’t answer, so I used a straight line.' : 'No road between those points, so I used a straight line.');
    }
    this.changed();
  }

  /* ---- lining a drawing up with real roads ---- */
  // Clicks placed close together are a rough tracing, not separate drives.
  traced(i) { const a = this.points[i], b = this.points[i + 1], m = b.mpp || a.mpp; return !!m && dist([a.lng, a.lat], [b.lng, b.lat]) < 240 * m; }
  // Stretches between places you typed. Everything inside one gets matched together.
  runs() { const out = []; let a = 0; for (let i = 1; i < this.points.length; i++) if (this.points[i].typed || i === this.points.length - 1) { out.push([a, i]); a = i; } return out; }
  rough(a, b) { return this.legs.slice(a, b).some((l, k) => l.kind === 'line' || (!l.fit && (l.sketch || (b - a > 1 && this.traced(a + k))))); }
  get loose() { return this.runs().some(([a, b]) => this.rough(a, b)); }

  // The one-click button. A second press on a route that already fits tries a looser match.
  async snapAll() {
    if (!this.legs.length || this.busy) return;
    const runs = this.runs(), rough = runs.filter(([a, b]) => this.rough(a, b));
    const again = runs.filter(([a, b]) => this.legs.slice(a, b).some((l) => l.fit));
    if (!rough.length && !again.length) return this.say('The route already follows the roads.');
    this.mark(); this.roads = true;
    if (!rough.length) this.say('Trying a looser match. Undo brings the last one back.');
    await Promise.all((rough.length ? rough : again).map(([a, b]) => {
      const now = Math.max(...this.legs.slice(a, b).map((l) => l.wide || 1));
      return this.fit(a, b, rough.length ? 1 : now >= 3 ? 1 : now * 1.8);
    }));
  }
  async fit(a, b, wide) {
    const legs = this.legs.slice(a, b), pts = this.points.slice(a, b + 1), pos = (p) => p.raw || [p.lng, p.lat];
    // The rough shape: drawings as drawn, tracings point to point, long drives as already routed.
    const shape = [pos(pts[0])];
    legs.forEach((l, k) => { if (l.sketch) shape.push(...l.sketch.slice(1, -1)); else if (l.kind === 'road' && l.line?.length > 2 && !this.traced(a + k)) shape.push(...l.line.slice(1, -1)); shape.push(pos(pts[k + 1])); });
    const long = lineLength(shape), mpp = Math.max(...legs.map((l) => l.mpp || 0), ...pts.map((p) => p.mpp || 0)) || long / 400;
    const job = Symbol();
    for (const l of legs) { l.job = job; l.busy = true; l.line ||= shape; }
    this.changed();
    // A point shared with a neighbouring stretch stays put; loose ends may slide onto the road.
    const holdStart = pts[0].typed || a > 0, holdEnd = pts.at(-1).typed || b < this.points.length - 1;
    let r = null, failed = false;
    try { for (const w of [wide, wide * 2, wide * 4]) if ((r = await snap(shape, { mpp, wide: w, holdStart, holdEnd }))) { wide = w; break; } } catch (e) { console.error(e); failed = true; }
    if (r && r.z < 13) r.line = await polish(r.line, r.z);
    if (!legs.every((l) => l.job === job && this.legs.includes(l))) return;
    if (!r && legs.length === 1) {
      // The road outlines didn't load or nothing fits; ask the route service before giving up.
      try { const d = await drive([shape[0], shape.at(-1)]); if (d && lineLength(d.line) < long * 1.6 && Math.max(...d.off) < Math.max(400, long * 0.1)) r = d; } catch { failed = true; }
      if (legs[0].job !== job) return;
    }
    for (const l of legs) l.busy = false;
    if (r) {
      const cuts = [0];
      for (const p of pts.slice(1, -1)) { let k = cuts.at(-1), bd = Infinity; for (let i = k; i < r.line.length; i++) { const d = dist(pos(p), r.line[i]); if (d < bd) { bd = d; k = i; } } cuts.push(k); }
      cuts.push(r.line.length - 1);
      legs.forEach((l, k) => { const part = r.line.slice(cuts[k], cuts[k + 1] + 1); Object.assign(l, { kind: 'road', fit: true, wide, line: part.length > 1 ? part : [r.line[cuts[k]], r.line[cuts[k + 1]]] }); });
      pts.forEach((p, k) => { if (p.typed || (k === 0 && holdStart) || (k === pts.length - 1 && holdEnd)) return; p.raw ||= [p.lng, p.lat]; [p.lng, p.lat] = r.line[cuts[k]]; });
    } else {
      for (const l of legs) if (l.sketch || !(l.line?.length > 2)) { l.kind = 'line'; delete l.fit; if (l.sketch) l.line = l.sketch; }
      this.say(failed ? 'The road map didn’t load, so I kept your drawing. Try Snap to roads again.' : 'There are no roads near that line, so I kept your drawing.');
    }
    this.changed();
  }
  get busy() { return this.legs.some((l) => l.busy); }
  get ready() { return this.points.length > 1 && !this.busy; }
  // One continuous line, and how far along it each point sits.
  full() {
    const out = [];
    let straight = [], prev = null;
    // Longitudes keep counting past 180 so a trip across the date line stays in one piece.
    const whole = (l) => l.map(([x, y]) => { if (prev !== null) x += Math.round((prev - x) / 360) * 360; prev = x; return [x, y]; });
    // Runs of straight lines bend softly instead of turning on the spot.
    const flush = () => { if (straight.length) { const s = curve(straight); out.push(...(out.length ? s.slice(1) : s)); straight = []; } };
    for (const l of this.legs) {
      const g = whole(l.line);
      if (l.kind === 'line') straight.push(...(straight.length ? g.slice(1) : g));
      else { flush(); out.push(...(out.length ? g.slice(1) : g)); }
    }
    flush();
    const line = unspur(out, this.points.slice(1, -1).filter((p) => !p.show).map((p) => [p.lng, p.lat]));
    return { line, marks: this.marks(line) };
  }
  marks(line) {
    // Nearest place on the line for each point, always moving forward.
    const cum = [0];
    for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + dist(line[i - 1], line[i]));
    let from = 0;
    return this.points.map((p, k) => {
      if (k === 0) return 0;
      if (k === this.points.length - 1) return cum.at(-1);
      let best = from, bd = Infinity;
      for (let i = from; i < line.length; i++) { const d = dist([p.lng, p.lat], line[i]); if (d < bd) { bd = d; best = i; } }
      from = best;
      return cum[best];
    });
  }
}
// Wide views use a simplified road map. Ask the route service for the full detail along the same roads.
async function polish(line, z) {
  const long = lineLength(line), n = Math.min(14, Math.max(4, Math.round(long / 4000)));
  try {
    const { pts } = resample(line, n), r = await drive(pts);
    if (!r) return line;
    const full = unspur(r.line, r.snapped.slice(1, -1)), ratio = lineLength(full) / long, room = Math.max(60, 4e7 / 2 ** z / 400);
    const { pts: check } = resample(full, 80);
    const off = check.map((p) => Math.min(...line.map((q) => dist(p, q)))).sort((a, b) => a - b);
    return ratio > 0.94 && ratio < 1.09 && off[72] < room * 3 ? full : line;
  } catch { return line; }
}
function tidy(stroke) {
  const n = Math.min(400, Math.max(12, stroke.length)), { pts } = resample(stroke, n), s = n / 90;
  const x = gaussian(pts.map((p) => p[0]), s), y = gaussian(pts.map((p) => p[1]), s);
  return pts.map((_, i) => [x[i], y[i]]);
}
// Catmull-Rom through sparse points; dense drawings pass straight through.
function curve(p) {
  if (p.length < 3 || p.length > 60) return p;
  const out = [p[0]], g = (i) => p[Math.max(0, Math.min(p.length - 1, i))];
  for (let i = 0; i < p.length - 1; i++) for (let k = 1; k <= 24; k++) {
    const t = k / 24, a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2);
    out.push([0, 1].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3)));
  }
  return out;
}
// Shaping points can land on a side road, which adds a short there-and-back. Cut those out.
export function unspur(line, vias) {
  const most = Math.min(6000, lineLength(line) * 0.06); // longer than this was probably on purpose
  for (const v of vias) {
    let k = -1, bd = Infinity;
    line.forEach((p, i) => { const d = dist(p, v); if (d < bd) { bd = d; k = i; } });
    if (k < 1 || k > line.length - 2) continue;
    let a = k, b = k;
    while (a > 0 && b < line.length - 1) {
      const pa = line[a - 1], pb = line[b + 1];
      if (dist(pa, pb) < 12) { a--; b++; }
      else if (near(pa, line[b], pb) < 12) a--;
      else if (near(pb, line[a], pa) < 12) b++;
      else break;
    }
    if (b > a && lineLength(line.slice(a, b + 1)) / 2 < most) line = [...line.slice(0, a + 1), ...line.slice(b + 1)];
  }
  return line;
}
function near(p, a, b) {
  const c = Math.cos((p[1] * Math.PI) / 180), ax = (a[0] - p[0]) * c, ay = a[1] - p[1], bx = (b[0] - p[0]) * c, by = b[1] - p[1];
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0;
  return Math.hypot(ax + dx * t, ay + dy * t) * 111195;
}
