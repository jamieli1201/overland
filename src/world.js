// Draws the real ground: satellite tiles over real heights, in true Earth coordinates.
import * as THREE from 'three';
import { ecef, enu, sub, dot, lngOf, latOf, RAD, R, clamp } from './geo.js';
import { URLS, get } from './services.js';
import { loadDem, demNow, tileUrl, key } from './dem.js';

const GRID = 64, IMG_MAX = 14, TOP = 3;
const vert = `
  #include <common>
  attribute float shade; uniform vec3 uvT; varying vec2 vUv; varying float vShade; varying float vD;
  void main() { vUv = uv * uvT.z + uvT.xy; vShade = shade; vec4 p = modelViewMatrix * vec4(position, 1.0); vD = length(p.xyz); gl_Position = projectionMatrix * p; }`;
const frag = `
  uniform sampler2D map; uniform float range; uniform vec3 haze; varying vec2 vUv; varying float vShade; varying float vD;
  void main() {
    vec3 c = texture2D(map, vUv).rgb;
    float l = dot(c, vec3(.299, .587, .114));
    c = mix(vec3(l), c, 1.14);
    c = pow(max(c, 0.), vec3(.88)) * 1.1;
    c *= vShade;
    float h = 1. - exp(-pow(max(vD - range * .9, 0.) / (range * 5.5), 1.25));
    gl_FragColor = vec4(mix(c, haze, h * .85), 1.);
  }`;

class Tile {
  constructor(z, x, y) {
    Object.assign(this, { z, x, y, key: key(z, x, y), used: 0, mesh: null, state: 0 });
    const n = 2 ** z, w = lngOf(x / n), e = lngOf((x + 1) / n), t = latOf(y / n), b = latOf((y + 1) / n);
    this.box = [w, b, e, t];
    this.mid = ecef((w + e) / 2, (t + b) / 2, 2000);
    this.up = enu((w + e) / 2, (t + b) / 2).u;
    this.rad = Math.max(...[[w, t], [e, t], [w, b], [e, b]].map((c) => Math.hypot(...sub(ecef(c[0], c[1], 2000), this.mid)))) + Math.min(5000, 4e7 / n);
    this.texel = (156543 * Math.cos(((t + b) / 2) * RAD)) / n;
  }
}

export class World {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.gl = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    this.gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera();
    this.cam.matrixAutoUpdate = false;
    this.haze = new THREE.Color(0.66, 0.74, 0.83);
    this.gl.setClearColor(this.haze, 1);
    this.tiles = new Map(); this.queue = []; this.active = 0; this.tick = 0;
    this.index = grid();
  }
  size(w, h) { if (this.w !== w || this.h !== h) { this.w = w; this.h = h; this.gl.setPixelRatio(1); this.gl.setSize(w, h, false); } }
  tile(z, x, y) { const k = key(z, x, y); let t = this.tiles.get(k); if (!t) this.tiles.set(k, (t = new Tile(z, x, y))); return t; }

  // The tiles that give one satellite pixel per screen pixel for this view.
  pick(cam, detail = 1) {
    const out = [], px = (2 * cam.tan) / this.h / detail, alt = Math.hypot(...cam.pos) - R + 22000;
    const horizon = Math.sqrt(2 * R * Math.max(alt, 1000)) + Math.sqrt(2 * R * 9000);
    const tx = cam.tan * cam.aspect, nx = 1 / Math.hypot(1, tx), ny = 1 / Math.hypot(1, cam.tan);
    const walk = (z, x, y) => {
      const t = this.tile(z, x, y), d = sub(t.mid, cam.pos), far = Math.hypot(...d);
      if (far - t.rad > horizon) return;
      const f = dot(d, cam.fwd);
      if (f < -t.rad) return;
      if (Math.abs(dot(d, cam.right)) * nx - f * tx * nx > t.rad || Math.abs(dot(d, cam.up)) * ny - f * cam.tan * ny > t.rad) return;
      const near = Math.max(far - t.rad, cam.range * 0.2);
      if (z < IMG_MAX && (z < TOP + 1 || t.texel > near * px * 1.25)) { for (let i = 0; i < 4; i++) walk(z + 1, x * 2 + (i & 1), y * 2 + (i >> 1)); return; }
      t.far = far; out.push(t);
    };
    for (let x = 0; x < 2 ** TOP; x++) for (let y = 0; y < 2 ** TOP; y++) walk(TOP, x, y);
    return out.sort((a, b) => a.far - b.far);
  }
  request(t) {
    if (t.state) return t.ready;
    t.state = 1;
    return (t.ready = new Promise((res) => { this.queue.push(() => this.fetch(t).then(res)); this.pump(); }));
  }
  pump() { while (this.active < 20 && this.queue.length) { this.active++; this.queue.shift()().finally(() => { this.active--; this.pump(); }); } }
  async fetch(t) {
    const dz = Math.max(0, Math.min(12, t.z - 3)), k = 2 ** (t.z - dz), dx = Math.floor(t.x / k), dy = Math.floor(t.y / k);
    // Map servers skip a beat now and then. Keep asking for a while, and remember a piece that still didn't come.
    const gone = (e) => { if (e.status !== 404 && e.status !== 400) t.soft = true; return null; };
    const dem = loadDem(dz, dx, dy).ready.catch(gone);
    let bmp = null;
    try { bmp = await createImageBitmap(await (await get(tileUrl(URLS.satellite, t.z, t.x, t.y), { tries: 6 })).blob()); } catch (e) { gone(e); }
    const g = await dem;
    if (bmp) {
      const tex = new THREE.Texture(bmp);
      tex.flipY = false; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 8; tex.needsUpdate = true;
      t.tex = tex; t.uvT = new THREE.Vector3(0, 0, 1);
    } else {
      // A missing picture borrows the matching part of the tile above it.
      let a = t;
      while (a.z > TOP && !a.tex) { a = this.tile(a.z - 1, a.x >> 1, a.y >> 1); if (!a.tex && a.state !== 2) await this.direct(a); }
      const s = 2 ** (t.z - a.z);
      t.tex = a.tex || blank(); t.shared = true; t.uvT = new THREE.Vector3((t.x % s) / s, (t.y % s) / s, 1 / s);
    }
    this.build(t, g, k, t.x - dx * k, t.y - dy * k);
    t.state = 2; t.used = this.tick;
  }
  async direct(a) { try { const b = await createImageBitmap(await (await get(tileUrl(URLS.satellite, a.z, a.x, a.y), { tries: 1 })).blob()); a.tex = new THREE.Texture(b); a.tex.flipY = false; a.tex.needsUpdate = true; } catch {} }
  build(t, dem, k, ox, oy) {
    const n = GRID + 1, size = 2 ** t.z, pos = new Float32Array((n * n + 4 * n) * 3), uv = new Float32Array((n * n + 4 * n) * 2), sh = new Float32Array(n * n + 4 * n), H = new Float32Array(n * n);
    const c = [], s = [];
    for (let i = 0; i < n; i++) { const l = lngOf((t.x + i / GRID) / size) * RAD; c.push(Math.cos(l)); s.push(Math.sin(l)); }
    const cell = (t.texel * 256) / GRID;
    const read = (i, j) => {
      if (!dem) return 0;
      const u = clamp(((ox + i / GRID) / k) * dem.n - 0.5, 0, dem.n - 1), v = clamp(((oy + j / GRID) / k) * dem.n - 0.5, 0, dem.n - 1);
      const a = Math.min(u | 0, dem.n - 2), b = Math.min(v | 0, dem.n - 2), fu = u - a, fv = v - b, q = b * dem.n + a, h = dem.h;
      return (h[q] * (1 - fu) + h[q + 1] * fu) * (1 - fv) + (h[q + dem.n] * (1 - fu) + h[q + dem.n + 1] * fu) * fv;
    };
    let q = 0;
    const put = (i, j, h, sv) => {
      const lat = latOf((t.y + j / GRID) / size) * RAD, sp = Math.sin(lat), cp = Math.cos(lat), N = 6378137 / Math.sqrt(1 - 0.0066943799901413165 * sp * sp);
      pos[q * 3] = (N + h) * cp * c[i] - t.mid[0]; pos[q * 3 + 1] = (N + h) * cp * s[i] - t.mid[1]; pos[q * 3 + 2] = (N * 0.9933056200098587 + h) * sp - t.mid[2];
      uv[q * 2] = i / GRID; uv[q * 2 + 1] = j / GRID; sh[q++] = sv;
    };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) H[j * n + i] = read(i, j);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      // Light from the north-west adds a little relief to the flat satellite picture.
      const gx = (read(i + 1, j) - read(i - 1, j)) / (2 * cell), gy = (read(i, j + 1) - read(i, j - 1)) / (2 * cell);
      const l = Math.hypot(gx, gy, 0.55), d = (gx * 0.5 + gy * 0.5 + 0.55 * 0.7) / l;
      put(i, j, H[j * n + i], clamp(1 + (d - 0.7) * 0.55, 0.62, 1.3));
    }
    const drop = cell * 3;
    for (let i = 0; i < n; i++) put(i, 0, H[i] - drop, sh[i]);
    for (let i = 0; i < n; i++) put(i, GRID, H[GRID * n + i] - drop, sh[GRID * n + i]);
    for (let j = 0; j < n; j++) put(0, j, H[j * n] - drop, sh[j * n]);
    for (let j = 0; j < n; j++) put(GRID, j, H[j * n + GRID] - drop, sh[j * n + GRID]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('shade', new THREE.BufferAttribute(sh, 1));
    g.setIndex(this.index);
    const m = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, side: THREE.DoubleSide, uniforms: { map: { value: t.tex }, uvT: { value: t.uvT }, range: { value: 1 }, haze: { value: this.haze } } });
    t.mesh = new THREE.Mesh(g, m); t.mesh.frustumCulled = false; t.mesh.visible = false;
    this.scene.add(t.mesh);
  }
  // Everything this view needs, fully loaded. Used for exports.
  async settle(cam, detail) { const list = this.pick(cam, detail); await Promise.all(list.map((t) => this.request(t))); return list; }
  // Best picture available right now; missing pieces show the coarser tile until they arrive.
  live(cam, detail) {
    const want = this.pick(cam, detail), show = new Map();
    let missing = 0;
    for (const t of want) {
      if (t.state === 2) { show.set(t.key, t); continue; }
      missing++; this.request(t);
      let z = t.z, x = t.x, y = t.y;
      while (z > TOP) { z--; x >>= 1; y >>= 1; const p = this.tiles.get(key(z, x, y)); if (p?.state === 2) { show.set(p.key, p); break; } }
    }
    return { list: [...show.values()], share: want.length ? 1 - missing / want.length : 1 };
  }
  // Coarse tiles first, so there is always something to stand on.
  warm(cam, up = 3) { const s = new Set(); for (const t of this.pick(cam)) { const z = Math.max(TOP, t.z - up), k = 2 ** (t.z - z); s.add(this.tile(z, Math.floor(t.x / k), Math.floor(t.y / k))); } return Promise.all([...s].map((t) => this.request(t))); }
  render(cam, list) {
    const now = ++this.tick;
    this.scene.children.forEach((m) => (m.visible = false));
    for (const t of list) {
      t.used = now; t.mesh.visible = true;
      t.mesh.position.set(t.mid[0] - cam.pos[0], t.mid[1] - cam.pos[1], t.mid[2] - cam.pos[2]);
      t.mesh.material.uniforms.range.value = cam.range;
      t.mesh.material.polygonOffset = true; t.mesh.material.polygonOffsetFactor = (IMG_MAX - t.z) * 1; t.mesh.material.polygonOffsetUnits = (IMG_MAX - t.z) * 2;
    }
    aim(this.cam, cam, cam.range * 0.04, cam.range * 30 + 6e5);
    this.gl.render(this.scene, this.cam);
    if (this.tiles.size > 1500) this.trim(now);
  }
  trim(now) {
    const old = [...this.tiles.values()].filter((t) => t.state === 2 && t.used < now - 90 && t.z > TOP + 2).sort((a, b) => a.used - b.used).slice(0, 500);
    for (const t of old) this.drop(t);
  }
  drop(t) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh.material.dispose(); if (!t.shared) { t.tex.dispose(); t.tex.image?.close?.(); } this.tiles.delete(t.key); }
  // Pieces that didn't arrive get a fresh start. Returns how many there were.
  retry() { const list = [...this.tiles.values()].filter((t) => t.soft && t.state === 2); list.forEach((t) => this.drop(t)); return list.length; }
}
// Points a three.js camera the same way as ours, with the eye at the origin.
export function aim(c, cam, near, far) {
  c.fov = cam.fov; c.aspect = cam.aspect; c.near = near; c.far = far; c.updateProjectionMatrix();
  const { right: r, up: u, fwd: f } = cam;
  c.matrix.set(r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, 0, 0, 0, 1);
  c.matrixWorldNeedsUpdate = true;
}
let none;
const blank = () => { if (!none) { none = new THREE.DataTexture(new Uint8Array([120, 125, 118, 255]), 1, 1); none.needsUpdate = true; } return none; };
function grid() {
  const n = GRID + 1, a = [];
  const quad = (p, q, r, s) => a.push(p, r, q, q, r, s);
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) quad(j * n + i, j * n + i + 1, (j + 1) * n + i, (j + 1) * n + i + 1);
  const e = n * n;
  for (let i = 0; i < GRID; i++) {
    quad(i, i + 1, e + i, e + i + 1); quad(GRID * n + i, GRID * n + i + 1, e + n + i, e + n + i + 1);
    quad(i * n, (i + 1) * n, e + 2 * n + i, e + 2 * n + i + 1); quad(i * n + GRID, (i + 1) * n + GRID, e + 3 * n + i, e + 3 * n + i + 1);
  }
  return new THREE.BufferAttribute(new Uint16Array(a), 1);
}
