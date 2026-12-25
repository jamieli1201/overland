// The 3D navigation arrow: two clean facets meeting at a ridge, soft edges, a soft shadow on the ground.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { aim } from './world.js';
import { enu, project, RAD } from './geo.js';

const TIP = [0, 1.14], WING = [0.84, -0.88], NOTCH = [0, -0.46];

// Outline of the right half from tip to notch, with rounded corners, as [x, y] points.
function half() {
  const out = [];
  const corner = (p, a, b, r, n) => {
    const d = (q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; }, u = d(a), v = d(b);
    const s = [p[0] + u[0] * r, p[1] + u[1] * r], e = [p[0] + v[0] * r, p[1] + v[1] * r];
    for (let i = 0; i <= n; i++) { const t = i / n, k = 1 - t; out.push([k * k * s[0] + 2 * k * t * p[0] + t * t * e[0], k * k * s[1] + 2 * k * t * p[1] + t * t * e[1]]); }
  };
  const left = [-WING[0], WING[1]];
  corner(TIP, left, WING, 0.3, 24);
  const tip = out.splice(0, out.length).filter((p) => p[0] >= -1e-6);
  corner(WING, TIP, NOTCH, 0.26, 20);
  const wing = out.splice(0, out.length);
  corner(NOTCH, WING, left, 0.22, 18);
  const notch = out.splice(0, out.length).filter((p) => p[0] >= -1e-6);
  tip[0][0] = 0; notch.at(-1)[0] = 0;
  return [...tip, ...wing, ...notch];
}
function body() {
  const line = half(), n = line.length, BEV = 0.085, SIDE = 0.07, RIDGE = 0.34, STEPS = 7, v = [], idx = [];
  // Inward normals along the half outline; the ends stay on the centre line.
  const nor = line.map((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    if (i === 0) return [0, -1]; if (i === n - 1) return [0, 1];
    return [dy / l, -dx / l];
  });
  const ring = (inset, z, lift) => line.map((p, i) => {
    const x = Math.max(0, p[0] + nor[i][0] * inset), y = p[1] + nor[i][1] * inset * (i === 0 ? 1.25 : i === n - 1 ? 1.05 : 1);
    return [x, y, z + lift * RIDGE * Math.max(0, 1 - x / 0.82)];
  });
  const rings = [ring(0, 0, 0), ring(0, SIDE, 0.15)];
  for (let k = 1; k <= STEPS; k++) { const a = (k / STEPS) * Math.PI / 2; rings.push(ring(BEV * (1 - Math.cos(a)), SIDE + BEV * Math.sin(a), 0.15 + 0.85 * Math.sin(a))); }
  const add = (side) => {
    const base = v.length / 3;
    for (const r of rings) for (const p of r) v.push(p[0] * side, p[1], p[2]);
    const tri = (a, b, c) => (side > 0 ? idx.push(a, b, c) : idx.push(a, c, b));
    for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < n - 1; i++) { const a = base + k * n + i, b = a + 1, c = a + n, d = c + 1; tri(a, c, b); tri(b, c, d); }
    // Caps: every triangle is wound explicitly so the top faces up and the bottom faces down.
    const cap = (pts, at, up) => {
      const q = pts.map((p) => new THREE.Vector2(p[0], p[1]));
      for (const f of THREE.ShapeUtils.triangulateShape(q, [])) {
        const area = (q[f[1]].x - q[f[0]].x) * (q[f[2]].y - q[f[0]].y) - (q[f[2]].x - q[f[0]].x) * (q[f[1]].y - q[f[0]].y);
        (area > 0) === up ? tri(at + f[0], at + f[1], at + f[2]) : tri(at + f[0], at + f[2], at + f[1]);
      }
    };
    cap(rings.at(-1), base + (rings.length - 1) * n, true); cap(line, base, false);
  };
  add(1); add(-1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(idx);
  return toCreasedNormals(mergeVertices(g, 1e-4), 0.42);
}
function shadowTexture() {
  const c = document.createElement('canvas'), S = 256; c.width = c.height = S;
  const g = c.getContext('2d'), k = S / 4.2, pts = half();
  g.shadowColor = '#000'; g.shadowBlur = 22; g.shadowOffsetX = S * 4; g.fillStyle = '#000';
  g.beginPath();
  [...pts, ...pts.slice().reverse().map((p) => [-p[0], p[1]])].forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](S / 2 + p[0] * k - S * 4, S / 2 - p[1] * k));
  g.fill(); g.fill();
  return new THREE.CanvasTexture(c);
}

export class Arrow {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.gl = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
    this.gl.setClearColor(0, 0);
    this.gl.toneMapping = THREE.NoToneMapping;
    this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(this.gl);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.27;
    this.mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.35 });
    this.mesh = new THREE.Mesh(body(), this.mat);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 4.2), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, opacity: 0.5, depthWrite: false }));
    this.sun = new THREE.DirectionalLight(0xffffff, 2.0); this.fill = new THREE.DirectionalLight(0xbfd4ff, 0.42);
    this.scene.add(this.shadow, this.mesh, this.sun, this.sun.target, this.fill, this.fill.target);
    for (const m of [this.mesh, this.shadow]) m.matrixAutoUpdate = false;
    this.cam = new THREE.PerspectiveCamera(); this.cam.matrixAutoUpdate = false;
  }
  // Draws the arrow into a small square around itself and returns where that square goes.
  draw(cam, place, W, H, { heading, bank = 0, color = '#ffffff', size = 0.052 }) {
    const f = enu(place.lng, place.lat), P = place.pos, q = project(cam, P);
    if (q[2] <= 0) return null;
    const unit = size * 2 * cam.tan * q[2], h = heading * RAD; // metres per arrow unit, so it keeps its size on screen
    const F = [0, 1, 2].map((i) => f.e[i] * Math.sin(h) + f.n[i] * Math.cos(h)), Rt = [0, 1, 2].map((i) => f.e[i] * Math.cos(h) - f.n[i] * Math.sin(h)), U = f.u;
    const at = P.map((v, i) => v - cam.pos[i]);
    const base = new THREE.Matrix4().set(Rt[0], F[0], U[0], at[0], Rt[1], F[1], U[1], at[1], Rt[2], F[2], U[2], at[2], 0, 0, 0, 1);
    const s = new THREE.Matrix4().makeScale(unit, unit, unit);
    this.shadow.matrix.copy(base).multiply(s).multiply(new THREE.Matrix4().makeTranslation(0.05, -0.1, 0.01));
    this.mesh.matrix.copy(base).multiply(s).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.3)).multiply(new THREE.Matrix4().makeRotationX(0.2)).multiply(new THREE.Matrix4().makeRotationY(bank));
    this.mat.color.set(color);
    // The light stays to the camera's upper left, so one facet is always brighter.
    const lit = (l, r, u, b) => { l.position.set(...[0, 1, 2].map((i) => at[i] + (cam.right[i] * r + f.u[i] * u - cam.fwd[i] * b) * unit * 10)); l.target.position.set(...at); l.updateMatrixWorld(); l.target.updateMatrixWorld(); };
    lit(this.sun, -1.7, 0.8, 0.25); lit(this.fill, 1.2, 0.8, 0.8);
    const box = Math.ceil((size * H * 5.2) / 2) * 2, x = Math.round(q[0] * W - box / 2), y = Math.round(q[1] * H - box / 2);
    if (this.box !== box) { this.box = box; this.gl.setPixelRatio(1); this.gl.setSize(box, box, false); }
    aim(this.cam, cam, q[2] * 0.3, q[2] * 3);
    this.cam.setViewOffset(W, H, x, y, box, box);
    this.gl.render(this.scene, this.cam);
    return { x, y, box };
  }
}
