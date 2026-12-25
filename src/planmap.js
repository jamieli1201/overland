// The flat map where the route is put together: click to add, drag to draw, drag a point to move it.
import maplibregl from 'maplibre-gl/dist/maplibre-gl.js';
import { URLS } from './services.js';
import { COLORS } from './overlay.js';

const line = (coords) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } });
const EMPTY = { type: 'FeatureCollection', features: [] };

export class PlanMap extends EventTarget {
  constructor(el, trip) {
    super();
    this.trip = trip; this.tool = 'click'; this.marks = new Map(); this.color = COLORS.blue;
    this.map = new maplibregl.Map({ container: el, style: URLS.map, center: [15, 30], zoom: 1.7, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, maxPitch: 0, doubleClickZoom: false });
    this.map.touchZoomRotate.disableRotation();
    this.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    this.map.on('style.load', () => this.layers());
    trip.addEventListener('change', () => this.refresh());
    this.bind();
  }
  layers() {
    const m = this.map;
    // English place names, and soft hills so you can see where the mountains are.
    for (const l of m.getStyle().layers) if (l.type === 'symbol' && l.layout?.['text-field'] && !/shield/.test(l.id)) m.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']]);
    m.addSource('hills', { type: 'raster-dem', tiles: [URLS.terrain], encoding: 'terrarium', tileSize: 512, maxzoom: 12 });
    const under = m.getStyle().layers.find((l) => /^(tunnel|aeroway|highway|road)/.test(l.id))?.id;
    m.addLayer({ id: 'hills', type: 'hillshade', source: 'hills', paint: { 'hillshade-exaggeration': 0.32, 'hillshade-shadow-color': '#5c6470', 'hillshade-accent-color': '#8b929c' } }, under);
    m.addSource('route', { type: 'geojson', data: EMPTY }); m.addSource('stroke', { type: 'geojson', data: EMPTY });
    const base = { type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' } };
    m.addLayer({ ...base, id: 'route-case', source: 'route', paint: { 'line-color': '#fff', 'line-width': 8 } });
    m.addLayer({ ...base, id: 'route', source: 'route', paint: { 'line-color': this.color, 'line-width': 4.5 } });
    m.addLayer({ ...base, id: 'route-hit', source: 'route', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 22 } });
    m.addLayer({ ...base, id: 'stroke', source: 'stroke', paint: { 'line-color': this.color, 'line-width': 4.5, 'line-opacity': 0.75 } });
    this.loaded = true; this.refresh(); this.fit(false);
  }
  // Metres on the ground per screen pixel right now: how precise a click or a drawing can be.
  mpp() { return (78271.517 * Math.cos((this.map.getCenter().lat * Math.PI) / 180)) / 2 ** this.map.getZoom(); }
  setColor(c) { this.color = c === '#ffffff' ? '#1b1d21' : c; if (this.loaded) for (const l of ['route', 'stroke']) this.map.setPaintProperty(l, 'line-color', this.color); document.documentElement.style.setProperty('--route', this.color); }
  setTool(t) {
    this.tool = t;
    this.map.getContainer().dataset.tool = t;
    t === 'draw' ? this.map.dragPan.disable() : this.map.dragPan.enable();
  }
  bind() {
    const m = this.map, box = m.getCanvasContainer();
    m.on('click', (e) => {
      if (this.tool !== 'click' || this.skip) { this.skip = false; return; }
      if (this.closePop()) return;
      const p = e.lngLat.wrap();
      this.trip.append(p.lng, p.lat, { mpp: this.mpp() });
    });
    // Grab the line itself to pull the route somewhere else.
    m.on('mousemove', 'route-hit', () => { if (this.tool === 'click' && !this.pull) box.style.cursor = 'grab'; });
    m.on('mouseleave', 'route-hit', () => { if (!this.pull) box.style.cursor = ''; });
    m.on('mousedown', 'route-hit', (e) => {
      if (this.tool !== 'click' || e.originalEvent.button) return;
      e.preventDefault();
      const start = e.point; let p = null;
      const i = this.legAt(e.lngLat);
      this.pull = true;
      const move = (v) => {
        if (!p && Math.hypot(v.point.x - start.x, v.point.y - start.y) < 5) return;
        if (!p) p = this.trip.insert(i + 1, v.lngLat.lng, v.lngLat.lat, { mpp: this.mpp() });
        else this.trip.move(p, v.lngLat.lng, v.lngLat.lat, false);
      };
      m.on('mousemove', move);
      m.once('mouseup', (v) => { m.off('mousemove', move); this.pull = false; box.style.cursor = ''; if (p) { this.skip = true; setTimeout(() => (this.skip = false), 60); this.trip.move(p, v.lngLat.lng, v.lngLat.lat); } });
    });
    // Freehand drawing.
    let pts = null, px = null;
    const at = (e) => { const r = box.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const add = (e) => { const q = at(e); if (px && Math.hypot(q[0] - px[0], q[1] - px[1]) < 3) return; px = q; const l = m.unproject(q); pts.push([l.lng, l.lat]); m.getSource('stroke')?.setData(line(pts.length > 1 ? pts : [pts[0], pts[0]])); };
    box.addEventListener('pointerdown', (e) => {
      if (this.tool !== 'draw' || e.button || !e.isPrimary || e.target.closest('.pin,.maplibregl-popup')) return;
      this.closePop();
      pts = []; px = null;
      const last = this.trip.points.at(-1), q = at(e);
      this.joined = false;
      if (last) { const l = m.project([last.lng, last.lat]); if (Math.hypot(l.x - q[0], l.y - q[1]) < 28) { this.joined = true; pts.push([last.lng, last.lat]); } }
      add(e); box.setPointerCapture(e.pointerId);
    });
    box.addEventListener('pointermove', (e) => { if (pts) add(e); });
    const end = () => { if (!pts) return; const p = pts; pts = null; m.getSource('stroke')?.setData(EMPTY); this.trip.draw(p, this.joined, this.mpp()); };
    box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
  }
  legAt(l) {
    let best = 0, bd = Infinity;
    const q = this.map.project(l);
    this.trip.legs.forEach((leg, i) => { for (const c of leg.line || []) { const p = this.map.project(c), d = Math.hypot(p.x - q.x, p.y - q.y); if (d < bd) { bd = d; best = i; } } });
    return best;
  }
  refresh() {
    if (!this.loaded) return;
    const t = this.trip;
    this.map.getSource('route').setData({ type: 'FeatureCollection', features: t.legs.filter((l) => l.line?.length > 1).map((l) => line(l.line)) });
    const alive = new Set();
    t.points.forEach((p, i) => {
      alive.add(p.id);
      let mk = this.marks.get(p.id);
      if (!mk) {
        const el = document.createElement('button');
        el.type = 'button';
        mk = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([p.lng, p.lat]).addTo(this.map);
        mk.on('dragstart', () => { this.closePop(); t.mark(); mk.busy = true; });
        mk.on('dragend', () => { const l = mk.getLngLat(), q = t.points.find((x) => x.id === p.id); setTimeout(() => (mk.busy = false), 50); if (q) { if (!q.typed) q.name = ''; t.move(q, l.lng, l.lat); if (!q.name && q.show) t.autoname(q); } });
        el.addEventListener('click', (e) => { e.stopPropagation(); if (!mk.busy) this.pop(p.id); });
        this.marks.set(p.id, mk);
      }
      const el = mk.getElement(), end = i === 0 || i === t.points.length - 1;
      el.className = 'pin maplibregl-marker' + (end || p.show ? '' : ' via') + (i === t.points.length - 1 && i ? ' last' : '');
      el.setAttribute('aria-label', p.name || 'Point ' + (i + 1));
      if (!mk.busy) mk.setLngLat([p.lng, p.lat]);
    });
    for (const [id, mk] of this.marks) if (!alive.has(id)) { mk.remove(); this.marks.delete(id); }
  }
  pop(id) {
    this.closePop();
    const t = this.trip, p = t.points.find((x) => x.id === id);
    if (!p) return;
    const el = document.createElement('div'); el.className = 'pop';
    el.innerHTML = '<label class="field"><span>Name in the video</span><input type="text" placeholder="No name"></label><button type="button" class="quiet danger">Remove point</button>';
    const input = el.querySelector('input'); input.value = p.show ? p.name : '';
    input.addEventListener('input', () => { p.name = input.value.trim(); p.show = !!p.name; p.typed = true; t.changed(); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') this.closePop(); e.stopPropagation(); });
    el.querySelector('.danger').addEventListener('click', () => { this.closePop(); t.remove(p); });
    this.popup = new maplibregl.Popup({ closeButton: false, offset: 16, maxWidth: '240px', closeOnClick: false }).setLngLat([p.lng, p.lat]).setDOMContent(el).addTo(this.map);
    input.focus();
  }
  closePop() { const p = this.popup; this.popup = null; p?.remove(); return !!p; }
  fit(animate = true) {
    const pts = this.trip.legs.flatMap((l) => l.line || []).concat(this.trip.points.map((p) => [p.lng, p.lat]));
    if (!pts.length) return;
    const b = pts.reduce((a, c) => a.extend(c), new maplibregl.LngLatBounds(pts[0], pts[0]));
    this.map.fitBounds(b, { padding: { top: 110, bottom: 70, left: innerWidth > 760 ? 400 : 50, right: 70 }, maxZoom: 13, duration: animate ? 700 : 0 });
  }
}
