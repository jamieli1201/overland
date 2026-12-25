// The free map services. None of them needs an account or a key.
import { dist } from './geo.js';
export const URLS = Object.assign({
  search: 'https://photon.komoot.io/api/',
  reverse: 'https://photon.komoot.io/reverse',
  route: ['https://router.project-osrm.org/route/v1/driving/', 'https://routing.openstreetmap.de/routed-car/route/v1/driving/'],
  terrain: 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp',
  satellite: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg',
  map: 'https://tiles.openfreemap.org/styles/positron',
  roads: 'https://tiles.openfreemap.org/planet',
}, globalThis.OVERLAND_URLS || {});
export const CREDIT = 'Sentinel-2 cloudless by EOX (contains modified Copernicus Sentinel data 2024) · Copernicus DEM · Mapterhorn · © OpenStreetMap';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function get(url, { tries = 3, timeout = 20000, signal } = {}) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const s = AbortSignal.timeout(timeout);
      const r = await fetch(url, { signal: signal ? AbortSignal.any([signal, s]) : s });
      if (r.ok) return r;
      err = Object.assign(new Error('HTTP ' + r.status), { status: r.status });
      if (r.status === 404 || r.status === 400) break;
    } catch (e) { if (signal?.aborted) throw e; err = e; }
    await wait(400 * 2 ** i);
  }
  throw err;
}
const latin = (s) => s && /[A-Za-z]/.test(s) ? s.replace(/[^\u0000-\u024f\u1e00-\u1eff'’ -]+/g, ' ').replace(/\s+/g, ' ').trim() : '';

export async function search(q, near, signal) {
  const bias = near ? `&lat=${near[1].toFixed(3)}&lon=${near[0].toFixed(3)}` : '';
  const j = await (await get(`${URLS.search}?q=${encodeURIComponent(q)}&limit=6&lang=en${bias}`, { tries: 2, signal })).json();
  const seen = new Set(), out = [];
  for (const f of j.features || []) {
    const p = f.properties, name = p.name || p.street || p.city;
    if (!name) continue;
    const where = [p.city, p.county, p.state, p.country].filter((v, i, a) => v && v !== name && a.indexOf(v) === i).slice(-2).join(', ');
    const key = name + where;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, where, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] });
  }
  return out;
}
// The nearest town name for a clicked point, in Latin letters, or nothing.
export async function nameOf(lng, lat) {
  try {
    const j = await (await get(`${URLS.reverse}?lon=${lng.toFixed(5)}&lat=${lat.toFixed(5)}&lang=en`, { tries: 1 })).json();
    const p = j.features?.[0]?.properties || {};
    for (const k of [p.osm_key === 'place' && p.osm_value !== 'neighbourhood' && p.name, p.city, p.town, p.village, p.district, p.county, p.name]) {
      const v = latin(k || '');
      if (v.length > 1) return v;
    }
  } catch {}
  return '';
}
let host = 0;
// Drives through the given points. Returns the road line and how far each point was from a road.
export async function drive(points, signal) {
  const path = points.map((p) => p[0].toFixed(5) + ',' + p[1].toFixed(5)).join(';') + '?overview=full&geometries=geojson';
  let err;
  for (let i = 0; i < URLS.route.length; i++) {
    const h = (host + i) % URLS.route.length;
    try {
      const j = await (await get(URLS.route[h] + path, { tries: 2, signal })).json();
      if (j.code !== 'Ok') return null;
      host = h;
      return { line: j.routes[0].geometry.coordinates, off: j.waypoints.map((w, k) => w.distance ?? dist(w.location, points[k])), snapped: j.waypoints.map((w) => w.location) };
    } catch (e) { if (signal?.aborted) throw e; if (e.status === 400) return null; err = e; }
  }
  throw err;
}
