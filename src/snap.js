// Lines a rough drawing up with real roads.
// It reads the outline of every road near the drawing, joins them into a network, and finds the drive through it
// that best fits the whole shape, so a wobbly line still ends up on the road you meant.
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import { URLS, get } from './services.js';
import { resample, mx, my, lngOf, latOf, clamp, RAD } from './geo.js';

// How willing we are to use each kind of road. Lower is better.
const KIND = { motorway: 0.8, trunk: 0.8, primary: 0.84, secondary: 0.9, tertiary: 1, minor: 1.16, busway: 2, service: 1.7, track: 1.6, ferry: 2.6, path: 4 };
const CAP = { 14: 9, 13: 12, 12: 26, 11: 36, 10: 40 };
let index;
const tileset = () => (index ||= get(URLS.roads).then((r) => r.json()).then((j) => ({ url: j.tiles[0], max: j.maxzoom ?? 14 })).catch((e) => { index = null; throw e; }));
const cache = new Map();
async function roads(url, z, x, y) {
  const k = z + '/' + x + '/' + y;
  if (!cache.has(k)) {
    if (cache.size > 80) cache.delete(cache.keys().next().value);
    cache.set(k, get(url.replace('{z}', z).replace('{x}', x).replace('{y}', y)).then((r) => r.arrayBuffer()).then((b) => {
      const layer = new VectorTile(new Pbf(new Uint8Array(b))).layers.transportation, out = [];
      for (let i = 0; layer && i < layer.length; i++) {
        const f = layer.feature(i), p = f.properties;
        let cost = KIND[p.class];
        if (f.type !== 2 || !cost || p.indoor || /steps|corridor|platform/.test(p.subclass || '')) continue;
        if (p.service) cost = 3;
        if (p.access === 'no') cost *= 1.6;
        for (const g of f.loadGeometry()) if (g.length > 1) out.push({ cost, one: +p.oneway || 0, level: p.brunnel && p.brunnel !== 'ford' ? p.brunnel + (p.layer ?? '') : '', pts: g.map((q) => [(x + q.x / layer.extent) / 2 ** z, (y + q.y / layer.extent) / 2 ** z]) });
      }
      return out;
    }).catch((e) => { cache.delete(k); if (e.status === 404) return []; throw e; }));
  }
  return cache.get(k);
}

// sketch: [[lng, lat], ...]. mpp: metres per screen pixel when it was drawn, which tells how rough it can be.
export async function snap(sketch, { mpp, wide = 1, holdStart = false, holdEnd = false }) {
  const { pts, total } = resample(sketch, clamp(Math.round(sketch.length), 60, 220)), lat0 = pts[pts.length >> 1][1];
  const M = 40075016.686 * Math.cos(lat0 * RAD); // metres across the world map at this latitude
  const slack = clamp(mpp * 15, 22, total * 0.22 + 22) * wide, reach = slack * 4.2;
  const S = pts.map((p) => [mx(p[0]) * M, my(p[1]) * M]);

  // Finest road data that doesn't take a pile of downloads.
  const { url, max } = await tileset();
  let z = Math.min(14, max), want;
  for (; z > 6; z--) {
    want = new Set();
    const w = M / 2 ** z;
    for (const [x, y] of S) for (let i = Math.floor((x - reach) / w); i <= Math.floor((x + reach) / w); i++) for (let j = Math.floor((y - reach) / w); j <= Math.floor((y + reach) / w); j++) want.add(i + ',' + j);
    if (want.size <= (CAP[z] ?? 40)) break;
  }
  const n2 = 2 ** z, lists = await Promise.all([...want].map((k) => { const [i, j] = k.split(',').map(Number); return roads(url, z, ((i % n2) + n2) % n2, j).then((l) => ({ l, shift: Math.floor(i / n2) })); }));
  const eps = (M / n2 / 4096) * 3;

  const net = network(lists, M, S, reach, eps, clamp(1 + Math.log2(slack / 60) / 3, 1, 2.2), slack * 0.7);
  if (!net) return null;
  const route = best(net, S, total, slack, holdStart, holdEnd);
  if (!route) return null;
  // A result that wanders far from the drawing is worse than no result.
  let off = 0;
  for (const p of S) { let d = Infinity; for (const q of route) d = Math.min(d, Math.hypot(p[0] - q[0], p[1] - q[1])); off += d; }
  if (off / S.length > slack * 2.6 + 30) return null;
  return { line: route.map(([x, y]) => [lngOf(x / M), latOf(y / M)]), z, off: off / S.length, slack };
}

// Road pieces to a network. Pieces join where an end touches another road, or where two roads cross on the ground.
// A flyover and the street under it cross on the map but don't join.
function network(lists, M, S, reach, eps, strict, turn) {
  const X = [], Y = [], segs = [], ends = [], from = [], to = [], len = [], fac = [], fix = [];
  const near = (x, y, r) => { const r2 = r * r; for (const s of S) { const a = s[0] - x, b = s[1] - y; if (a * a + b * b < r2) return true; } return false; };
  let id = 0;
  for (const { l, shift } of lists) for (const r of l) {
    let prev = -1;
    const line = id++, P = finely(r.pts.map((p) => [(p[0] + shift) * M, p[1] * M]), reach / 6);
    for (let i = 0; i < P.length; i++) {
      const [x, y] = P[i];
      if (!near(x, y, reach)) { prev = -1; continue; }
      X.push(x); Y.push(y);
      const n = X.length - 1;
      if (prev >= 0) segs.push({ a: prev, b: n, line, level: r.level, cost: r.cost ** strict, one: r.one, cut: null });
      if (i === 0 || i === P.length - 1) { const q = P[i ? i - 1 : 1], d = Math.hypot(x - q[0], y - q[1]) || 1; ends.push({ n, line, level: r.level, dx: (x - q[0]) / d, dy: (y - q[1]) / d }); }
      prev = n;
    }
  }
  if (!segs.length || segs.length > 400000) return null;
  // Look things up by square.
  const cell = Math.max(eps * 8, 45), grid = new Map(), K = (i, j) => i * 1e7 + j;
  segs.forEach((s, q) => {
    const x0 = Math.min(X[s.a], X[s.b]) - eps, x1 = Math.max(X[s.a], X[s.b]) + eps, y0 = Math.min(Y[s.a], Y[s.b]) - eps, y1 = Math.max(Y[s.a], Y[s.b]) + eps;
    for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) for (let j = Math.floor(y0 / cell); j <= Math.floor(y1 / cell); j++) { const k = K(i, j), g = grid.get(k); g ? g.push(q) : grid.set(k, [q]); }
  });
  const edge = (a, b, d, f, c = 0) => { from.push(a); to.push(b); len.push(d); fac.push(f); fix.push(c); };
  // Changing streets costs a bit, so the route doesn't zigzag through side streets. Carrying straight on is free.
  const join = (a, b, bend) => { if (a !== b) { const d = Math.hypot(X[a] - X[b], Y[a] - Y[b]), c = bend ? turn : 0; edge(a, b, d, 1, c); edge(b, a, d, 1, c); } };
  const cut = (s, t) => {
    if (t < 1e-4) return s.a; if (t > 1 - 1e-4) return s.b;
    X.push(X[s.a] + (X[s.b] - X[s.a]) * t); Y.push(Y[s.a] + (Y[s.b] - Y[s.a]) * t);
    (s.cut ||= []).push([t, X.length - 1]);
    return X.length - 1;
  };
  for (const e of ends) {
    const x = X[e.n], y = Y[e.n], done = new Set();
    for (const q of grid.get(K(Math.floor(x / cell), Math.floor(y / cell))) || []) {
      const s = segs[q];
      if (s.a === e.n || s.b === e.n || done.has(s.line)) continue;
      const dx = X[s.b] - X[s.a], dy = Y[s.b] - Y[s.a], t = clamp(((x - X[s.a]) * dx + (y - Y[s.a]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      const d = Math.hypot(X[s.a] + dx * t - x, Y[s.a] + dy * t - y), tip = t === 0 || t === 1;
      if (d > eps || (s.level !== e.level && !tip && d > eps * 0.35)) continue;
      done.add(s.line);
      const c = (e.dx * dx + e.dy * dy) / (Math.hypot(dx, dy) || 1), on = t === 0 ? c : t === 1 ? -c : Math.abs(c);
      join(e.n, cut(s, t), on < 0.75);
    }
  }
  for (const [k, g] of grid) for (let i = 0; i < g.length; i++) {
    const s = segs[g[i]];
    if (s.level) continue;
    for (let j = i + 1; j < g.length; j++) {
      const r = segs[g[j]];
      if (r.level || r.line === s.line) continue;
      const ax = X[s.b] - X[s.a], ay = Y[s.b] - Y[s.a], bx = X[r.b] - X[r.a], by = Y[r.b] - Y[r.a], den = ax * by - ay * bx;
      if (Math.abs(den) < 1e-9) continue;
      const cx = X[r.a] - X[s.a], cy = Y[r.a] - Y[s.a], t = (cx * by - cy * bx) / den, u = (cx * ay - cy * ax) / den;
      if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) continue;
      if (K(Math.floor((X[s.a] + ax * t) / cell), Math.floor((Y[s.a] + ay * t) / cell)) !== k) continue; // count it once
      join(cut(s, t), cut(r, u), true);
    }
  }
  for (const s of segs) {
    const stops = [[0, s.a], ...(s.cut || []).sort((a, b) => a[0] - b[0]), [1, s.b]];
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1][1], b = stops[i][1], d = Math.hypot(X[a] - X[b], Y[a] - Y[b]);
      edge(a, b, d, s.cost * (s.one === -1 ? 2.6 : 1)); edge(b, a, d, s.cost * (s.one === 1 ? 2.6 : 1));
    }
  }
  const n = X.length, head = new Int32Array(n + 1), order = new Int32Array(from.length);
  for (const a of from) head[a + 1]++;
  for (let i = 0; i < n; i++) head[i + 1] += head[i];
  const at = head.slice();
  from.forEach((a, e) => (order[at[a]++] = e));
  return { X, Y, n, head, order, to, len, fac, fix };
}

// Long straight roads only have a point at each end. Add some in between so every part can be judged.
function finely(p, step) {
  const out = [p[0]];
  for (let i = 1; i < p.length; i++) {
    const [ax, ay] = p[i - 1], [bx, by] = p[i], n = Math.min(400, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out;
}

// Cheapest drive that passes the drawing's checkpoints in order. Leaving the drawing gets expensive quickly.
function best(net, S, total, slack, holdStart, holdEnd) {
  const { X, Y, n, head, order, to, len, fac, fix } = net, L = clamp(Math.round(total / (slack * 5)), 1, 24), m = S.length - 1;
  const dist = new Float64Array(n * L).fill(Infinity), back = new Int32Array(n * L).fill(-1), done = new Uint8Array(n * L), offs = new Float32Array(n * L).fill(-1);
  const off = (v, l) => {
    const k = v * L + l;
    if (offs[k] < 0) {
      let d = Infinity;
      const a = Math.max(0, Math.floor(((l - 0.3) / L) * m)), b = Math.min(m, Math.ceil(((l + 1.3) / L) * m));
      for (let i = a; i <= b; i++) { const x = S[i][0] - X[v], y = S[i][1] - Y[v], q = x * x + y * y; if (q < d) d = q; }
      offs[k] = d / (slack * slack);
    }
    return offs[k];
  };
  const heap = [], push = (k, d) => { heap.push([d, k]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const t = heap[0], e = heap.pop(); if (heap.length) { heap[0] = e; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } } return t; };
  const set = (k, d, b) => { if (d < dist[k]) { dist[k] = d; back[k] = b; push(k, d); } };
  const gap = (v, p) => Math.hypot(X[v] - p[0], Y[v] - p[1]);
  const [A, B] = [S[0], S[m]], wa = holdStart ? 5 : 2.6, wb = holdEnd ? 5 : 2.6; // reaching the ends matters more than cutting them short
  for (let v = 0; v < n; v++) if (head[v + 1] > head[v]) { const d = gap(v, A); if (d < slack * 3.5) set(v * L, d * wa, -1); }
  let goal = -1, top = Infinity;
  while (heap.length) {
    const [d, k] = pop();
    if (done[k]) continue;
    if (d >= top) break;
    done[k] = 1;
    const v = (k / L) | 0, l = k % L;
    if (l === L - 1) { const g = gap(v, B); if (g < slack * 3.5 && d + g * wb < top) { top = d + g * wb; goal = k; } }
    else set(k + 1, d + 0.55 * gap(v, S[Math.round(((l + 1) / L) * m)]), k);
    for (let e = head[v]; e < head[v + 1]; e++) { const j = order[e], u = to[j], q = u * L + l; if (!done[q]) set(q, d + len[j] * fac[j] * (1 + (off(v, l) + off(u, l)) / 2) + fix[j] + 0.01, k); }
  }
  if (goal < 0) return null;
  const out = [];
  for (let k = goal; k >= 0; k = back[k]) { const v = (k / L) | 0, p = [X[v], Y[v]], q = out.at(-1); if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.3) out.push(p); }
  return out.length > 1 ? out.reverse() : null;
}
