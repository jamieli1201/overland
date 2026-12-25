// Earth math. Everything is WGS84; positions are metres in doubles.
export const A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F), R = 6371008.8;
export const RAD = Math.PI / 180;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

export function ecef(lng, lat, h = 0, out = [0, 0, 0]) {
  const s = Math.sin(lat * RAD), c = Math.cos(lat * RAD), n = A / Math.sqrt(1 - E2 * s * s);
  out[0] = (n + h) * c * Math.cos(lng * RAD);
  out[1] = (n + h) * c * Math.sin(lng * RAD);
  out[2] = (n * (1 - E2) + h) * s;
  return out;
}
export function lla([x, y, z]) {
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - E2)), h = 0;
  for (let i = 0; i < 5; i++) {
    const s = Math.sin(lat), n = A / Math.sqrt(1 - E2 * s * s);
    h = p / Math.cos(lat) - n;
    lat = Math.atan2(z, p * (1 - (E2 * n) / (n + h)));
  }
  return [Math.atan2(y, x) / RAD, lat / RAD, h];
}
// East, north and up unit vectors at a place.
export function enu(lng, lat) {
  const sl = Math.sin(lng * RAD), cl = Math.cos(lng * RAD), sp = Math.sin(lat * RAD), cp = Math.cos(lat * RAD);
  return { e: [-sl, cl, 0], n: [-sp * cl, -sp * sl, cp], u: [cp * cl, cp * sl, sp] };
}
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export function dist(a, b) {
  const dy = (b[1] - a[1]) * RAD, dx = (b[0] - a[0]) * RAD;
  const s = Math.sin(dy / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dx / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
export function bearing(a, b) {
  const dx = (b[0] - a[0]) * RAD, y = Math.sin(dx) * Math.cos(b[1] * RAD);
  const x = Math.cos(a[1] * RAD) * Math.sin(b[1] * RAD) - Math.sin(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.cos(dx);
  return Math.atan2(y, x) / RAD;
}
export function lineLength(line) { let d = 0; for (let i = 1; i < line.length; i++) d += dist(line[i - 1], line[i]); return d; }

// Web mercator, 0..1
export const mx = (lng) => (lng + 180) / 360;
export const my = (lat) => { const s = Math.sin(clamp(lat, -85.05, 85.05) * RAD); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
export const lngOf = (x) => x * 360 - 180;
export const latOf = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD;

// Even spacing along a line. Returns points plus running distance in metres.
export function resample(line, n) {
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + dist(line[i - 1], line[i]));
  const total = cum[cum.length - 1], pts = [], at = [];
  let j = 1;
  for (let i = 0; i < n; i++) {
    const d = (total * i) / (n - 1);
    while (j < line.length - 1 && cum[j] < d) j++;
    const seg = cum[j] - cum[j - 1] || 1, t = clamp((d - cum[j - 1]) / seg, 0, 1);
    pts.push([lerp(line[j - 1][0], line[j][0], t), lerp(line[j - 1][1], line[j][1], t)]);
    at.push(d);
  }
  return { pts, at, total };
}
export function gaussian(arr, sigma) {
  if (sigma < 0.3) return Float64Array.from(arr);
  const r = Math.ceil(sigma * 3), k = [], n = arr.length, out = new Float64Array(n);
  let s = 0;
  for (let i = -r; i <= r; i++) { const w = Math.exp((-i * i) / (2 * sigma * sigma)); k.push(w); s += w; }
  // Reflect about the end points so the start and finish stay where they are.
  const get = (i) => i < 0 ? 2 * arr[0] - arr[Math.min(n - 1, -i)] : i >= n ? 2 * arr[n - 1] - arr[Math.max(0, 2 * n - 2 - i)] : arr[i];
  for (let i = 0; i < n; i++) { let v = 0; for (let j = -r; j <= r; j++) v += k[j + r] * get(i + j); out[i] = v / s; }
  return out;
}

// A camera that looks from one place at another, level with the horizon.
export function lookAt(from, to, fov, aspect) {
  const pos = ecef(...from), target = ecef(...to);
  const fwd = norm(sub(target, pos)), up0 = enu(from[0], from[1]).u;
  const right = norm(cross(fwd, up0)), up = cross(right, fwd);
  return { from, to, pos, target, fwd, right, up, fov, aspect, tan: Math.tan((fov * RAD) / 2), range: Math.hypot(...sub(target, pos)) };
}
// Returns [x, y, depth] with x and y in 0..1 from the top left. Depth is negative behind the camera.
export function project(cam, p) {
  const dx = p[0] - cam.pos[0], dy = p[1] - cam.pos[1], dz = p[2] - cam.pos[2];
  const z = dx * cam.fwd[0] + dy * cam.fwd[1] + dz * cam.fwd[2];
  const x = dx * cam.right[0] + dy * cam.right[1] + dz * cam.right[2];
  const y = dx * cam.up[0] + dy * cam.up[1] + dz * cam.up[2];
  const k = 1 / (Math.abs(z) * cam.tan || 1);
  return [0.5 + (x * k) / cam.aspect / 2, 0.5 - (y * k) / 2, z];
}
