// Turns a trip into a timed flight: where the arrow is and where the camera is on every frame.
import { ecef, enu, lla, lookAt, project, resample, gaussian, bearing, dist, clamp, lerp, smooth, RAD, R } from './geo.js';
import { Ground } from './dem.js';

export const FOV = 35, ASPECT = 16 / 9;
const KEY = 3; // Earth Studio gets a keyframe every third frame; everything here uses the same path.
const HOLD_IN = 0.6, HOLD_OUT = 1.1;

// Distance travelled over time: gentle start, steady middle, gentle stop.
function progress(t, T) {
  const a = HOLD_IN, b = T - HOLD_OUT, d = b - a, r = Math.min(0.3, 1.6 / d + 0.08), x = clamp((t - a) / d, 0, 1), v = 1 / (1 - r);
  // Cosine ramps in speed on both ends.
  const ramp = (u) => (u / 2 - (r / (2 * Math.PI)) * Math.sin((Math.PI * u) / r)) * v;
  if (x < r) return ramp(x);
  if (x > 1 - r) return 1 - ramp(1 - x);
  return ramp(r) + (x - r) * v;
}
const rel = (deg) => ((deg % 360) + 540) % 360 - 180;

export async function plan(trip, o, onProgress) {
  const { line, marks } = trip.full();
  const N = clamp(Math.round(line.length * 1.2), 500, 1600);
  const rs = resample(line, N), L = rs.total;
  if (!(L > 1)) throw new Error('The stops are in the same place.');
  const fps = o.fps, T = o.seconds, frames = Math.round(T * fps), KN = Math.ceil(frames / KEY) + 1;
  const speed = L / (T - HOLD_IN - HOLD_OUT);

  // Work on a flat plane around the trip for smoothing; longitudes stay continuous past 180°.
  const lng = [rs.pts[0][0]];
  for (let i = 1; i < N; i++) lng.push(lng[i - 1] + rel(rs.pts[i][0] - rs.pts[i - 1][0]));
  const lat = rs.pts.map((p) => p[1]);
  const at = (s, arr) => { const f = clamp(s, 0, 1) * (N - 1), i = Math.min(N - 2, f | 0); return lerp(arr[i], arr[i + 1], f - i); };

  const wide = o.camera === 'overview';
  // Far enough back that the ground moves at a comfortable pace.
  let range = clamp(speed * 2.35, 2400, 4.5e6) * o.distance;
  let extent = 0;
  const mid = [(Math.min(...lng) + Math.max(...lng)) / 2, (Math.min(...lat) + Math.max(...lat)) / 2];
  for (let i = 0; i < N; i += 4) extent = Math.max(extent, dist(mid, [lng[i], lat[i]]));
  if (wide) range = extent * 3.6 * o.distance;
  else range = Math.min(range, Math.max(extent * 3.6, 2400) * Math.max(1, o.distance));

  const ground = new Ground(clamp(Math.log2((4.0075e7 * Math.cos(mid[1] * RAD)) / range) + 0.9, 4, 12));
  const near = [];
  for (let i = 0; i < N; i += 6) near.push([lng[i], lat[i]]);
  await ground.load(near, 0.3, (f) => onProgress?.(f * 0.7));
  const h = Float64Array.from(rs.pts, (p, i) => ground.at(lng[i], lat[i]));

  const road = L / N < 60 ? streetLevel(h, L / (N - 1)) : h; // on long drives a rooftop is smaller than a pixel
  // How built-up it is around each spot, so rooftops don't count as hiding the street.
  const near4 = Math.max(1, Math.round((400 * (N - 1)) / L)), city = h.map((v, i) => { let m = 0; for (let j = Math.max(0, i - near4); j <= Math.min(N - 1, i + near4); j++) m = Math.max(m, h[j] - road[j]); return m > 4 && m < 180 && L / N < 60 ? m : 0; });

  const S = [], K = [];
  for (let k = 0; k < KN; k++) { K.push((k * KEY) / fps); S.push(progress(K[k], T)); }
  const kps = fps / KEY;

  // Where the camera looks: the arrow's path with the wiggles ironed out.
  const calm = 0.85 * clamp(o.distance, 0.45, 1) * kps;
  const sLng = gaussian(S.map((s) => at(s, lng)), calm), sLat = gaussian(S.map((s) => at(s, lat)), calm);
  const hs = gaussian(gaussian(h, N * 0.012), N * 0.012), sAlt = gaussian(S.map((s) => at(s, hs)), 1.1 * kps);

  // Which way it faces: the general direction of travel, turned slowly.
  const head = [];
  if (wide) {
    const a = [lng[0], lat[0]], b = [lng[N - 1], lat[N - 1]], loop = dist(a, b) < extent * 0.5;
    const base = loop ? 0 : bearing(a, b) - 62;
    for (let k = 0; k < KN; k++) head.push(base + lerp(-9, 9, smooth(k / (KN - 1))));
  } else {
    const w = 0.17;
    let prev = null;
    for (let k = 0; k < KN; k++) {
      const s = S[k], p = [at(s - w, lng), at(s - w, lat)], q = [at(s + w, lng), at(s + w, lat)];
      let b = dist(p, q) > L * 0.01 ? bearing(p, q) : prev ?? 0;
      if (prev !== null) b = prev + rel(b - prev);
      head.push(b); prev = b;
    }
    // Spread sharp turns out over more time, and hold back whatever is still too quick, so the view never whips around.
    const CAP = 13, fastest = (a) => { let m = 0; for (let k = 1; k < KN; k++) m = Math.max(m, Math.abs(a[k] - a[k - 1]) * kps); return m; };
    let g, sigma = 1.3;
    do g = gaussian(head, sigma * kps); while (fastest(g) * 0.8 > CAP && (sigma += 0.4) < Math.min(4, T / 4));
    const mean = g.reduce((a, b) => a + b, 0) / KN, hold = Math.min(0.8, CAP / Math.max(fastest(g), 1e-6));
    for (let k = 0; k < KN; k++) head[k] = mean + (g[k] - mean) * hold + lerp(7, -7, smooth(k / (KN - 1)));
  }

  const pitch0 = wide ? 46 : 28; // degrees the camera looks down
  const range0 = K.map((t) => {
    if (wide) return range * lerp(1.1, 1, smooth(t / T));
    return range * (1 + 0.38 * (1 - smooth(t / (T * 0.34))) + 0.24 * smooth((t - T * 0.76) / (T * 0.24)));
  });
  const place = (k, pitch) => {
    const to = wide ? [mid[0], mid[1], at(0.5, hs)] : [sLng[k], sLat[k], sAlt[k]];
    const base = ecef(...to), f = enu(to[0], to[1]), a = head[k] * RAD, p = pitch * RAD, d = range0[k];
    // Look a little past the arrow so it rides in the lower half of the frame.
    const lead = wide ? 0 : d * 0.07;
    const fw = [0, 1, 2].map((i) => f.e[i] * Math.sin(a) + f.n[i] * Math.cos(a));
    const tgt = [0, 1, 2].map((i) => base[i] + fw[i] * lead);
    const cam = [0, 1, 2].map((i) => tgt[i] - fw[i] * d * Math.cos(p) + f.u[i] * d * Math.sin(p));
    const from = lla(cam), aim = lla(tgt);
    from[0] = to[0] + rel(from[0] - to[0]); aim[0] = to[0] + rel(aim[0] - to[0]); aim[2] = to[2];
    return { from, aim };
  };

  if (wide) {
    // Pull back until the whole route sits inside the frame.
    for (let pass = 0; pass < 12; pass++) {
      let worst = 0;
      for (const k of [0, KN >> 1, KN - 1]) {
        const { from, aim } = place(k, pitch0), c = lookAt(from, aim, FOV, ASPECT);
        for (let i = 0; i < N; i += 8) { const q = project(c, ecef(lng[i], lat[i], h[i])); worst = Math.max(worst, q[2] <= 0 ? 3 : Math.abs(q[0] - 0.5) / 0.385, q[2] <= 0 ? 3 : (0.5 - q[1]) / 0.33, q[2] <= 0 ? 3 : (q[1] - 0.5) / 0.36); }
      }
      if (Math.abs(worst - 1) < 0.02) break;
      for (let k = 0; k < KN; k++) range0[k] *= lerp(1, worst, 0.85);
    }
    for (let k = 0; k < KN; k++) range0[k] *= o.distance;
  }

  // Load the ground under the camera, then lift the camera wherever a mountain is in the way.
  let cams = K.map((_, k) => place(k, pitch0));
  await ground.load(cams.filter((_, k) => k % 4 === 0).map((c) => c.from), 0.05, (f) => onProgress?.(0.7 + f * 0.3)).catch(() => {});
  const need = K.map((_, k) => {
    for (let p = pitch0; p < 68; p += 2) {
      const { from, aim } = place(k, p);
      const s = S[k], tx = at(s, lng), ty = at(s, lat), th = at(s, h);
      let ok = from[2] - ground.at(from[0], from[1]) > range0[k] * 0.06;
      for (let i = 1; ok && i < 26; i++) {
        const u = i / 26, d = range0[k];
        const alt = lerp(th, from[2], u) - (d * d * u * (1 - u)) / (2 * R);
        if (ground.at(lerp(tx, from[0], u), lerp(ty, from[1], u)) > alt + 12) ok = false;
      }
      if (ok) return p;
    }
    return 68;
  });
  const span = Math.round(1.1 * kps), high = need.map((_, k) => Math.max(...need.slice(Math.max(0, k - span), k + span + 1)));
  const pitch = gaussian(high, 0.8 * kps);
  cams = K.map((_, k) => place(k, pitch[k]));

  // A frame's camera sits on the straight line between its two keyframes, exactly as Earth Studio does it.
  const camera = (f, fov = FOV) => {
    const u = clamp(f / KEY, 0, KN - 1), i = Math.min(KN - 2, u | 0), t = u - i, a = cams[i], b = cams[i + 1];
    const mix = (p, q) => [lerp(p[0], q[0], t), lerp(p[1], q[1], t), lerp(p[2], q[2], t)];
    return lookAt(mix(a.from, b.from), mix(a.aim, b.aim), fov, ASPECT);
  };

  // The arrow points along the road, looking a short way ahead so it doesn't twitch.
  const look = clamp((range * 0.045) / L, 0.002, 0.08);
  const face = [];
  let prev = null;
  for (let f = 0; f <= frames; f++) {
    const s = progress(f / fps, T), p = [at(s - look, lng), at(s - look, lat)], q = [at(s + look, lng), at(s + look, lat)];
    let b = dist(p, q) > 0.5 ? bearing(p, q) : prev ?? 0;
    if (prev !== null) b = prev + rel(b - prev);
    face.push(b); prev = b;
  }
  const heading = gaussian(face, 0.16 * fps);

  const pts = Array.from({ length: N }, (_, i) => ecef(lng[i], lat[i], road[i]));
  const stops = trip.points.map((p, i) => ({ name: p.show ? p.name : '', s: marks[i] / marks.at(-1), lng: 0, lat: 0, h: 0 }));
  for (const p of stops) { p.lng = at(p.s, lng); p.lat = at(p.s, lat); p.h = at(p.s, road); p.pos = ecef(p.lng, p.lat, p.h); }

  return {
    N, L, lng, lat, h: road, city, pts, stops, frames, fps, seconds: T, range, ground, wide, camera, heading, cams, KEY,
    progress: (f) => progress(f / fps, T),
    at: (s) => [at(s, lng), at(s, lat), at(s, road)],
    // Smoothed ground height keeps the arrow from bouncing.
    rest: (s) => at(s, hs), look,
  };
}

// The height map includes rooftops, so in a city the line would ride over buildings. Roads can't climb that fast:
// anything steeper than a road gets pressed down to street level. Mountains over a tunnel are left alone.
function streetLevel(h, step) {
  const n = h.length, low = Float64Array.from(h), out = Float64Array.from(h), GRADE = 0.11 * step, far = Math.max(1, Math.round(1000 / step));
  for (let i = 1; i < n; i++) low[i] = Math.min(low[i], low[i - 1] + GRADE);
  for (let i = n - 2; i >= 0; i--) low[i] = Math.min(low[i], low[i + 1] + GRADE);
  for (let i = 0; i < n;) {
    if (h[i] - low[i] < 3) { i++; continue; }
    let j = i, top = 0;
    while (j < n && h[j] - low[j] >= 3) { top = Math.max(top, h[j] - low[j]); j++; }
    const keep = smooth((top - 110) / 70); // buildings are rarely over 110 m on a 30 m grid
    for (let k = i; k < j; k++) {
      const a = Math.max(0, k - far), b = Math.min(n - 1, k + far), climb = Math.abs(low[b] - low[a]) / ((b - a) * step || 1);
      out[k] = lerp(low[k], h[k], Math.max(keep, smooth((climb - 0.02) / 0.025))); // a mountain road, not a street
    }
    i = j;
  }
  return gaussian(out, Math.min(6, 40 / step));
}
