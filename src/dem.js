// Ground heights from terrain tiles (Terrarium encoding).
import { mx, my, clamp } from './geo.js';
import { URLS, get } from './services.js';

const tiles = new Map();
export const MAXZ = 12;
export const key = (z, x, y) => z + '/' + x + '/' + y;
export const tileUrl = (t, z, x, y) => t.replace('{z}', z).replace('{x}', x).replace('{y}', y);

async function decode(blob) {
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  const d = g.getImageData(0, 0, bmp.width, bmp.height).data, n = bmp.width, h = new Float32Array(n * n);
  for (let i = 0, j = 0; i < h.length; i++, j += 4) h[i] = d[j] * 256 + d[j + 1] + d[j + 2] / 256 - 32768;
  bmp.close();
  return { n, h };
}
export function loadDem(z, x, y) {
  const k = key(z, x, y);
  let t = tiles.get(k);
  if (!t) {
    t = { data: null };
    t.ready = get(tileUrl(URLS.terrain, z, x, y), { tries: 6 }).then((r) => r.blob()).then(decode)
      .catch((e) => { if (e.status === 404) return { n: 2, h: new Float32Array(4) }; tiles.delete(k); throw e; })
      .then((d) => (t.data = d));
    t.ready.catch(() => {});
    tiles.set(k, t);
    if (tiles.size > 400) for (const [kk, tt] of tiles) { if (tiles.size <= 320) break; if (tt.data && !tt.keep) tiles.delete(kk); }
  }
  return t;
}
export const demNow = (z, x, y) => tiles.get(key(z, x, y))?.data;

// Height at a place, from whatever level has been loaded for this trip.
export class Ground {
  constructor(z) { this.z = clamp(Math.round(z), 4, MAXZ); this.n = 2 ** this.z; this.last = null; this.lx = -1; this.ly = -1; }
  async load(points, pad = 0.35, onProgress) {
    const want = new Set();
    for (const p of points) {
      const x = mx(p[0]) * this.n, y = my(p[1]) * this.n;
      for (const dx of [-pad, pad]) for (const dy of [-pad, pad]) want.add(((Math.floor(x + dx) % this.n) + this.n) % this.n + ',' + clamp(Math.floor(y + dy), 0, this.n - 1));
    }
    let done = 0;
    await Promise.all([...want].map(async (s) => { const [x, y] = s.split(',').map(Number), t = loadDem(this.z, x, y); t.keep = true; await t.ready; onProgress?.(++done / want.size); }));
  }
  at(lng, lat) {
    const fx = mx(lng) * this.n, fy = my(lat) * this.n, x = Math.floor(fx), y = Math.floor(fy);
    if (x !== this.lx || y !== this.ly) { this.last = demNow(this.z, ((x % this.n) + this.n) % this.n, y); this.lx = x; this.ly = y; if (!this.last) this.lx = -1; }
    const t = this.last;
    if (!t) return 0;
    const u = clamp((fx - x) * t.n - 0.5, 0, t.n - 1.001), v = clamp((fy - y) * t.n - 0.5, 0, t.n - 1.001);
    const i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * t.n + i, h = t.h;
    return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + t.n] * (1 - a) + h[k + t.n + 1] * a) * b;
  }
}
