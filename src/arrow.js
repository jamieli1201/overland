// The 3D navigation arrow: two clean facets meeting at a ridge, soft edges, a soft shadow on the ground.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { aim } from './world.js';
import { enu, project, lookAt, ecef, RAD } from './geo.js';

// Rounds the corners of a polygon. r is one radius, or one per corner.
function soft(pts, r, n = 14) {
  const out = [], N = pts.length;
  pts.forEach((p, i) => {
    const rad = Array.isArray(r) ? r[i] : r;
    if (!rad) return out.push(p);
    const toward = (q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]), k = Math.min(rad, l * 0.49); return [p[0] + ((q[0] - p[0]) / l) * k, p[1] + ((q[1] - p[1]) / l) * k]; };
    const s = toward(pts[(i + N - 1) % N]), e = toward(pts[(i + 1) % N]);
    for (let k = 0; k <= n; k++) { const t = k / n, u = 1 - t; out.push([u * u * s[0] + 2 * u * t * p[0] + t * t * e[0], u * u * s[1] + 2 * u * t * p[1] + t * t * e[1]]); }
  });
  return out;
}
const circle = (r, y = 0, n = 72) => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * 2 * Math.PI) * r, y + Math.sin((i / n) * 2 * Math.PI) * r]);
const dart = (tip, wx, wy, notch) => [[0, tip], [wx, wy], [0, notch], [-wx, wy]];
const vee = (tip, wx, wy, w) => [[0, tip], [wx, wy], [wx - w * 0.62, wy - w * 0.78], [0, tip - w * 1.42], [-wx + w * 0.62, wy - w * 0.78], [-wx, wy]];

/* ---- building blocks ---- */
// A thin plate with softened edges.
function plate(mat, pts, { hole, z = 0, depth = 0.1, bevel = 0.035 } = {}) {
  const v = (l) => l.map((p) => new THREE.Vector2(p[0], p[1])), shape = new THREE.Shape(v(pts));
  if (hole) shape.holes.push(new THREE.Path(v(hole)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.001, depth - bevel * 2), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 4, curveSegments: 1 });
  g.translate(0, 0, z + bevel);
  return new THREE.Mesh(toCreasedNormals(g, 0.6), mat);
}
// Two facets meeting at a ridge, like a folded sheet.
function folded(mat, { tip, wing, notch, ridge = 0.3, bev = 0.07, side = 0.05, r = [0.26, 0.22, 0.18] }) {
  // Corners come back in order: tip, right wing, notch, left wing. Keep the right half, tip to notch.
  const C = 20, all = soft([[0, tip], wing, [0, notch], [-wing[0], wing[1]]], [r[0], r[1], r[2], r[1]], C), part = (k) => all.slice(k * (C + 1), (k + 1) * (C + 1));
  const line = [...part(0).filter((p) => p[0] >= -1e-6), ...part(1), ...part(2).filter((p) => p[0] >= -1e-6)];
  line[0] = [0, line[0][1]]; line[line.length - 1] = [0, line.at(-1)[1]];
  const n = line.length, STEPS = 7, v = [], idx = [];
  const nor = line.map((p, i) => {
    if (i === 0) return [0, -1]; if (i === n - 1) return [0, 1];
    const a = line[i - 1], b = line[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    return [dy / l, -dx / l];
  });
  const ring = (inset, z, lift) => line.map((p, i) => { const x = Math.max(0, p[0] + nor[i][0] * inset); return [i === 0 || i === n - 1 ? 0 : x, p[1] + nor[i][1] * inset * (i === 0 ? 1.25 : 1), z + lift * ridge * Math.max(0, 1 - x / (wing[0] * 1.02))]; });
  const rings = [ring(0, 0, 0), ring(0, side, 0.15)];
  for (let k = 1; k <= STEPS; k++) { const a = ((k / STEPS) * Math.PI) / 2; rings.push(ring(bev * (1 - Math.cos(a)), side + bev * Math.sin(a), 0.15 + 0.85 * Math.sin(a))); }
  for (const sd of [1, -1]) {
    const base = v.length / 3, tri = (a, b, c) => (sd > 0 ? idx.push(a, b, c) : idx.push(a, c, b));
    for (const q of rings) for (const p of q) v.push(p[0] * sd, p[1], p[2]);
    for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < n - 1; i++) { const a = base + k * n + i, b = a + 1, c = a + n, d = c + 1; tri(a, c, b); tri(b, c, d); }
    const cap = (pts, at, up) => {
      const q = pts.map((p) => new THREE.Vector2(p[0], p[1]));
      for (const f of THREE.ShapeUtils.triangulateShape(q, [])) {
        const area = (q[f[1]].x - q[f[0]].x) * (q[f[2]].y - q[f[0]].y) - (q[f[2]].x - q[f[0]].x) * (q[f[1]].y - q[f[0]].y);
        (area > 0) === up ? tri(at + f[0], at + f[1], at + f[2]) : tri(at + f[0], at + f[2], at + f[1]);
      }
    };
    cap(rings.at(-1), base + (rings.length - 1) * n, true); cap(line, base, false);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(idx);
  return new THREE.Mesh(toCreasedNormals(mergeVertices(g, 1e-4), 0.42), mat);
}
// A flat picture lying in the marker's plane, for soft light.
function glow(w, h, y, z, paint) {
  const c = document.createElement('canvas'); c.width = c.height = 256; paint(c.getContext('2d'), 256);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  m.position.set(0, y, z); m.userData.tint = true; m.renderOrder = 2;
  return m;
}

// A ball pressed flat: r wide, `flat` of that tall. It has its own material, so it stays bright on top and shades softly underneath.
function pebble(r, flat) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 64, 40), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.25, emissive: 0xffffff, emissiveIntensity: 0.06 }));
  m.scale.z = flat; m.position.z = r * flat * 0.4;
  return m;
}

/* ---- the twenty markers ---- */
// w white, a the line colour, k near-black. `cast` is the outline that throws the shadow.
const ARROW = soft(dart(1.1, 0.78, -0.82, -0.42), [0.2, 0.2, 0.16, 0.2]);
export const MARKERS = [
  ['slim', 'Slim fold', { cast: dart(1.2, 0.56, -0.82, -0.5), make: ({ w }) => [folded(w, { tip: 1.22, wing: [0.56, -0.84], notch: -0.52, ridge: 0.26 })] }],
  ['flat', 'Flat arrow', { cast: ARROW, make: ({ w }) => [plate(w, ARROW)] }],
  ['needle', 'Needle', { cast: [[0, 1.2], [0.3, -0.2], [0, -0.95], [-0.3, -0.2]], make: ({ w }) => [folded(w, { tip: 1.25, wing: [0.32, -0.22], notch: -0.98, ridge: 0.2, bev: 0.045, r: [0.16, 0.3, 0.14] })] }],
  ['wing', 'Wide wing', { cast: dart(0.78, 1.02, -0.66, -0.2), make: ({ w }) => [folded(w, { tip: 0.8, wing: [1.04, -0.68], notch: -0.2, ridge: 0.24 })] }],
  ['chevron', 'Chevron', { cast: vee(0.44, 0.8, -0.6, 0.34), make: ({ w }) => [plate(w, soft(vee(0.46, 0.82, -0.6, 0.34), [0.14, 0.12, 0.12, 0.08, 0.12, 0.12]))] }],
  ['double', 'Double chevron', { gap: 0.62, cast: [...vee(0.95, 0.72, 0.02, 0.27)], make: ({ w, a }) => [plate(w, soft(vee(0.98, 0.74, 0.02, 0.27), 0.08)), plate(a, soft(vee(0.32, 0.74, -0.64, 0.27), 0.08))] }],
  ['triangle', 'Soft triangle', { cast: [[0, 0.82], [0.7, -0.5], [-0.7, -0.5]], make: ({ w }) => [plate(w, soft([[0, 0.98], [0.8, -0.6], [-0.8, -0.6]], 0.42), { depth: 0.14, bevel: 0.05 })] }],
  ['split', 'Two tone', { cast: ARROW, make: ({ w, a }) => [plate(w, soft([[0, 1.1], [0, -0.42], [-0.78, -0.82]], [0.02, 0.02, 0.18])), plate(a, soft([[0, 1.1], [0.78, -0.82], [0, -0.42]], [0.02, 0.18, 0.02]))] }],
  ['outline', 'Outline', { gap: 0.42, cast: ARROW, shade: 0.35, make: ({ w }) => [plate(w, ARROW, { hole: soft(dart(0.68, 0.45, -0.46, -0.22), [0.1, 0.1, 0.08, 0.1]), bevel: 0.025 })] }],
  ['edge', 'Color with white edge', { cast: ARROW, make: ({ w, a }) => [plate(w, ARROW, { depth: 0.08 }), plate(a, soft(dart(0.8, 0.54, -0.56, -0.27), [0.14, 0.14, 0.1, 0.14]), { z: 0.06, depth: 0.06, bevel: 0.02 })] }],
  ['black', 'Black with white edge', { cast: ARROW, make: ({ w, k }) => [plate(w, ARROW, { depth: 0.08 }), plate(k, soft(dart(0.86, 0.6, -0.62, -0.31), [0.15, 0.15, 0.11, 0.15]), { z: 0.06, depth: 0.06, bevel: 0.02 })] }],
  ['compass', 'Compass needle', { cast: [[0, 1.1], [0.32, 0], [0, -1.1], [-0.32, 0]], make: ({ w, a }) => [plate(a, soft([[0, 1.12], [0.33, 0.01], [-0.33, 0.01]], [0.1, 0.02, 0.02])), plate(w, soft([[0.33, -0.01], [0, -1.12], [-0.33, -0.01]], [0.02, 0.1, 0.02]))] }],
  ['dot', 'Location dot', { cast: circle(0.6), make: ({ w, a }) => [plate(w, circle(0.62), { depth: 0.08 }), plate(a, circle(0.42), { z: 0.05, depth: 0.07, bevel: 0.03 })] }],
  ['beam', 'Dot with beam', { cast: circle(0.44), make: ({ w, a }) => [glow(2.3, 2.2, 1.1, 0.05, (g, S) => { const f = g.createRadialGradient(S / 2, S, 0, S / 2, S, S * 0.95); f.addColorStop(0, '#fff'); f.addColorStop(0.3, 'rgba(255,255,255,.8)'); f.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = f; g.beginPath(); g.moveTo(S / 2, S); g.arc(S / 2, S, S, -Math.PI / 2 - 0.44, -Math.PI / 2 + 0.44); g.fill(); }), plate(w, circle(0.5), { depth: 0.08 }), plate(a, circle(0.34), { z: 0.05, depth: 0.07, bevel: 0.03 })] }],
  ['ring', 'Ring', { gap: 0.45, cast: circle(0.55), shade: 0.35, make: ({ w }) => [plate(w, circle(0.6), { hole: circle(0.37), depth: 0.1, bevel: 0.04 })] }],
  ['drop', 'Pointer drop', { cast: circle(0.5), make: ({ w, a }) => { const tear = (r, tip) => { const t = Math.acos(r / tip), out = [[0, tip]]; for (let i = 0; i <= 60; i++) { const u = Math.PI / 2 - t - (i / 60) * (2 * Math.PI - 2 * t); out.push([Math.cos(u) * r, Math.sin(u) * r]); } return out; }; return [plate(w, soft(tear(0.62, 1.12), [0.12, ...Array(61).fill(0)]), { depth: 0.08 }), plate(a, circle(0.34), { z: 0.05, depth: 0.07, bevel: 0.03 })]; } }],
  ['puck', 'White puck', { cast: circle(0.78), make: ({ w, a }) => [plate(w, circle(0.8), { depth: 0.12, bevel: 0.045 }), plate(a, soft(dart(0.52, 0.38, -0.42, -0.2), [0.1, 0.1, 0.08, 0.1]), { z: 0.09, depth: 0.05, bevel: 0.015 })] }],
  ['badge', 'Color puck', { cast: circle(0.78), make: ({ w, a }) => [plate(w, circle(0.8), { depth: 0.09 }), plate(a, circle(0.68), { z: 0.05, depth: 0.07, bevel: 0.025 }), plate(w, soft(dart(0.46, 0.34, -0.37, -0.18), [0.09, 0.09, 0.07, 0.09]), { z: 0.1, depth: 0.05, bevel: 0.015 })] }],
  ['pearl', 'Pearl', { cast: circle(0.42), make: ({ w }) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.46, 48, 32), w); m.position.z = 0.4; return [m]; } }],
  ['trail', 'Light trail', { trail: true, cast: circle(0.2), shade: 0.45, make: ({ w }) => [glow(1.9, 1.9, 0, 0.02, (g, S) => { const f = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); f.addColorStop(0, 'rgba(255,255,255,.9)'); f.addColorStop(0.3, 'rgba(255,255,255,.42)'); f.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = f; g.fillRect(0, 0, S, S); }), pebble(0.24, 0.5)] }],
].map(([id, name, o]) => ({ id, name, ...o }));
export const SIZES = { small: 0.032, medium: 0.043, large: 0.056 };

function shadowTexture(pts) {
  const c = document.createElement('canvas'), S = 256; c.width = c.height = S;
  const g = c.getContext('2d'), k = S / 4.2;
  g.shadowColor = '#000'; g.shadowBlur = 20; g.shadowOffsetX = S * 4; g.fillStyle = '#000';
  g.beginPath(); pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](S / 2 + p[0] * k - S * 4, S / 2 - p[1] * k)); g.fill(); g.fill();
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
    const mat = (color, o = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.42, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.35, side: THREE.DoubleSide, ...o });
    this.mats = { w: mat(0xffffff), a: mat(0x2f7df6, { clearcoat: 0.15, roughness: 0.55 }), k: mat(0x15171b, { clearcoat: 0.2, roughness: 0.6 }) };
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 4.2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    this.made = new Map(); this.mesh = new THREE.Group();
    this.sun = new THREE.DirectionalLight(0xffffff, 2.0); this.fill = new THREE.DirectionalLight(0xbfd4ff, 0.42);
    this.scene.add(this.shadow, this.mesh, this.sun, this.sun.target, this.fill, this.fill.target);
    for (const m of [this.mesh, this.shadow]) m.matrixAutoUpdate = false;
    this.cam = new THREE.PerspectiveCamera(); this.cam.matrixAutoUpdate = false;
  }
  use(id) {
    const m = MARKERS.find((x) => x.id === id) || MARKERS[0];
    if (!this.made.has(m.id)) { const g = new THREE.Group(); g.add(...m.make(this.mats)); this.made.set(m.id, { group: g, cast: m.cast && shadowTexture(m.cast) }); }
    const k = this.made.get(m.id);
    if (this.now !== m.id) { this.now = m.id; this.mesh.clear(); this.mesh.add(k.group); this.shadow.visible = !!k.cast; if (k.cast) { this.shadow.material.map = k.cast; this.shadow.material.needsUpdate = true; } }
    this.shadow.material.opacity = m.shade ?? 0.5;
    return m;
  }
  // Draws the marker into a small square around itself and returns where that square goes.
  draw(cam, place, W, H, { marker, heading, bank = 0, color = '#2f7df6', size = SIZES.small }) {
    this.use(marker);
    const f = enu(place.lng, place.lat), P = place.pos, q = project(cam, P);
    if (q[2] <= 0) return null;
    const unit = size * 2 * cam.tan * q[2], h = heading * RAD; // metres per arrow unit, so it keeps its size on screen
    const F = [0, 1, 2].map((i) => f.e[i] * Math.sin(h) + f.n[i] * Math.cos(h)), Rt = [0, 1, 2].map((i) => f.e[i] * Math.cos(h) - f.n[i] * Math.sin(h)), U = f.u;
    const at = P.map((v, i) => v - cam.pos[i]);
    const base = new THREE.Matrix4().set(Rt[0], F[0], U[0], at[0], Rt[1], F[1], U[1], at[1], Rt[2], F[2], U[2], at[2], 0, 0, 0, 1);
    const s = new THREE.Matrix4().makeScale(unit, unit, unit);
    this.shadow.matrix.copy(base).multiply(s).multiply(new THREE.Matrix4().makeTranslation(0.05, -0.1, 0.01));
    // Lean the marker toward the camera a little, whichever way it's heading, so it always reads clearly.
    const lean = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(...cam.right), 0.34), spin = base.clone().setPosition(0, 0, 0);
    this.mesh.matrix.makeTranslation(...at).multiply(lean).multiply(spin).multiply(s).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.12)).multiply(new THREE.Matrix4().makeRotationY(bank));
    const accent = color === '#ffffff' ? '#22252b' : color;
    this.mats.a.color.set(accent);
    this.mesh.traverse((m) => { if (m.userData.tint) m.material.color.set(this.now === 'trail' ? '#ffffff' : accent); });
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

// A small picture of a marker for the picker.
let studio, view;
export function thumb(canvas, marker, color) {
  studio ||= new Arrow();
  const p = 0.62, d = 40000;
  view ||= lookAt([0, 40 - (d * Math.cos(p)) / 111000, d * Math.sin(p)], [0, 40, 0], 35, 1.5);
  const H = canvas.height * 1.0, W = H * 1.5, b = studio.draw(view, { lng: 0, lat: 40, pos: ecef(0, 40, 0) }, W, H, { marker, heading: 24, color, size: marker === 'trail' ? 0.62 : 0.31 }), g = canvas.getContext('2d');
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.drawImage(studio.canvas, b.x + (canvas.width - W) / 2, b.y + H * 0.03);
}
