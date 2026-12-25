import { Trip } from './route.js';
import { PlanMap } from './planmap.js';
import { plan } from './flight.js';
import { World } from './world.js';
import { drawOverlay, COLORS } from './overlay.js';
import { MARKERS, thumb } from './arrow.js';
import { search, CREDIT } from './services.js';
import { espFile, overlayMov, video, openFootage, merge, save } from './export.js';
import { lineLength, clamp } from './geo.js';

const $ = (id) => document.getElementById(id);
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('overland.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('overland.' + k, JSON.stringify(v)); } catch {} } };
const kept = store.get('settings', {});
if (!kept.trail) delete kept.marker; // the light trail became the default, so start everyone on it once
const set = Object.assign({ seconds: 12, camera: 'follow', distance: 0, color: 'blue', names: true, size: 2160, fps: 30, marker: 'trail', markerSize: 'small' }, kept, { trail: true });
const trip = new Trip();
const map = new PlanMap($('map'), trip);
let mode = 'plan';
window.overland = { trip, map, set };

/* ---------- messages ---------- */
let toastTimer;
function toast(text) { ($('export').open ? $('export') : document.body).append($('toast')); $('toast').textContent = text; $('toast').classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), 4200); }
trip.addEventListener('note', (e) => toast(e.detail));

/* ---------- stops ---------- */
let menu = null;
function closeMenu() { menu?.el.remove(); menu = null; }
function icon(d) { return `<svg viewBox="0 0 20 20"><path d="${d}"/></svg>`; }
function stopRow(p, i, last) {
  const el = document.createElement('div');
  el.className = 'stop' + (p ? ' set' : '') + (last && i ? ' last' : '');
  const input = document.createElement('input');
  input.type = 'text'; input.autocomplete = 'off'; input.spellcheck = false; input.value = p ? p.name : ''; input.id = 'stop-' + (p ? p.id : 'new');
  input.placeholder = p ? 'Point on the map' : i === 0 ? 'Where did you start?' : i === 1 ? 'Where did you go?' : 'Add another stop';
  input.setAttribute('aria-label', input.placeholder);
  el.append(input);
  if (p) {
    const x = document.createElement('button'); x.type = 'button'; x.className = 'x'; x.innerHTML = icon('M5 5l10 10M15 5L5 15'); x.setAttribute('aria-label', 'Remove ' + (p.name || 'point')); x.onclick = () => trip.remove(p);
    el.append(x);
    el.draggable = true; el.dataset.i = i;
    el.ondragstart = (e) => { if (document.activeElement === input) return e.preventDefault(); e.dataTransfer.setData('text/x-stop', i); };
    const ours = (e) => e.dataTransfer.types.includes('text/x-stop'); // not a video being dropped on the page
    el.ondragover = (e) => { if (ours(e)) { e.preventDefault(); el.classList.add('over'); } }; el.ondragleave = () => el.classList.remove('over');
    el.ondrop = (e) => { if (!ours(e)) return; e.preventDefault(); el.classList.remove('over'); const from = +e.dataTransfer.getData('text/x-stop'); trip.reorder(from, i); };
  }
  let timer, ctl;
  const pick = (r) => {
    closeMenu(); clearTimeout(timer); ctl?.abort();
    if (p) { trip.mark(); Object.assign(p, { name: r.name, typed: true, show: true }); trip.move(p, r.lng, r.lat); }
    else { trip.append(r.lng, r.lat, { name: r.name, typed: true }); }
    map.fit();
    requestAnimationFrame(() => $('stop-new')?.focus());
  };
  const show = (list) => {
    closeMenu();
    if (document.activeElement !== input) return;
    const ul = document.createElement('ul'); ul.id = 'results'; ul.setAttribute('role', 'listbox');
    const b = input.getBoundingClientRect(); Object.assign(ul.style, { left: b.left + 'px', top: b.bottom + 6 + 'px', width: b.width + 'px' });
    if (!list) ul.innerHTML = '<li class="none">Search isn’t answering. Click the map instead.</li>';
    else if (!list.length) ul.innerHTML = '<li class="none">No place with that name.</li>';
    else list.forEach((r, k) => { const li = document.createElement('li'); li.setAttribute('role', 'option'); li.setAttribute('aria-selected', !k); li.textContent = r.name; const s = document.createElement('small'); s.textContent = r.where; li.append(s); li.onpointerdown = (e) => { e.preventDefault(); pick(r); }; ul.append(li); });
    document.body.append(ul); menu = { el: ul, list: list || [], i: 0 };
  };
  input.oninput = () => {
    clearTimeout(timer); ctl?.abort();
    const q = input.value.trim();
    if (q.length < 2) return closeMenu();
    timer = setTimeout(async () => {
      ctl = new AbortController(); const mine = ctl;
      const near = trip.points.at(-1);
      try { const r = await search(q, near && [near.lng, near.lat], mine.signal); if (!mine.signal.aborted) show(r); } catch { if (!mine.signal.aborted) show(null); }
    }, 220);
  };
  input.onkeydown = (e) => {
    if (e.key === 'Escape') { closeMenu(); input.blur(); }
    if (!menu?.list.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); menu.i = (menu.i + (e.key === 'ArrowDown' ? 1 : -1) + menu.list.length) % menu.list.length; [...menu.el.children].forEach((c, k) => { c.setAttribute('aria-selected', k === menu.i); if (k === menu.i) c.scrollIntoView({ block: 'nearest' }); }); }
    if (e.key === 'Enter') { e.preventDefault(); pick(menu.list[menu.i]); }
  };
  input.onblur = () => { closeMenu(); clearTimeout(timer); ctl?.abort(); input.value = p ? p.name : ''; };
  return el;
}
function drawStops() {
  const active = document.activeElement, typing = active?.closest?.('#stops') && active.value && active.id;
  if (typing && menu) return; // don't pull the box out from under someone typing
  const box = $('stops'), rows = [], pts = trip.points;
  let hidden = 0;
  const flush = () => { if (hidden) { const d = document.createElement('div'); d.className = 'via'; d.textContent = hidden === 1 ? '1 point in between' : hidden + ' points in between'; rows.push(d); hidden = 0; } };
  pts.forEach((p, i) => { const end = i === 0 || i === pts.length - 1; if (!end && !p.show) return hidden++; flush(); rows.push(stopRow(p, i, i === pts.length - 1)); });
  if (mode === 'plan') rows.push(stopRow(null, pts.length));
  const keep = active?.id;
  box.replaceChildren(...rows);
  if (keep && box.querySelector('#' + keep)) $(keep).focus();
}

/* ---------- settings ---------- */
const DIST = () => 2.1 ** set.distance;
function press(box, v) { for (const b of box.querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.v === String(v)); }
function showSettings() {
  $('seconds').value = set.seconds; $('secondsOut').value = set.seconds + ' s';
  $('distance').value = set.distance; $('distanceOut').value = Math.abs(set.distance) < 0.03 ? 'Auto' : DIST().toFixed(1) + '×';
  press($('camera'), set.camera); press($('size'), set.size); press($('fps'), set.fps);
  $('names').checked = set.names;
  for (const b of $('colors').children) b.setAttribute('aria-pressed', b.dataset.v === set.color);
  map.setColor(COLORS[set.color]);
  showMarker();
  store.set('settings', set);
}
for (const [k, c] of Object.entries(COLORS)) { const b = document.createElement('button'); b.type = 'button'; b.dataset.v = k; b.style.background = c; b.setAttribute('aria-label', k + ' line'); b.onclick = () => { set.color = k; showSettings(); player.draw(); }; $('colors').append(b); }
// Twenty markers to pick from. The little pictures are drawn by the same code as the video.
function showMarker() {
  const m = MARKERS.find((x) => x.id === set.marker) || MARKERS[0], b = $('marker');
  b.querySelector('b').textContent = m.name; press($('markerSize'), set.markerSize);
  try { thumb(b.querySelector('canvas'), m.id, COLORS[set.color]); if (!$('markers').hidden) for (const x of $('markers').firstElementChild.children) { x.setAttribute('aria-pressed', x.dataset.v === m.id); thumb(x.querySelector('canvas'), x.dataset.v, COLORS[set.color]); } } catch (e) { console.error(e); }
}
MARKERS.forEach((m, i) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.v = m.id; b.title = m.name; b.setAttribute('aria-label', m.name); b.innerHTML = `<canvas width="104" height="84"></canvas><i>${i + 1}</i>`; b.onclick = () => { set.marker = m.id; showSettings(); player.draw(); }; $('markers').firstElementChild.append(b); });
$('marker').onclick = () => { const open = $('markers').hidden; $('markers').hidden = !open; $('marker').setAttribute('aria-expanded', open); if (open) { showMarker(); $('markers').scrollIntoView({ block: 'nearest' }); } };
$('markerSize').onclick = (e) => { const v = e.target.closest('button')?.dataset.v; if (v) { set.markerSize = v; showSettings(); player.draw(); } };
$('seconds').oninput = (e) => { set.seconds = +e.target.value; showSettings(); player.replan(); };
$('distance').oninput = (e) => { set.distance = +e.target.value; if (Math.abs(set.distance) < 0.08) set.distance = 0; showSettings(); player.replan(); };
$('camera').onclick = (e) => { const v = e.target.closest('button')?.dataset.v; if (v) { set.camera = v; showSettings(); player.replan(0); } };
$('names').onchange = (e) => { set.names = e.target.checked; showSettings(); player.draw(); };
const look = () => ({ color: set.color, names: set.names, marker: set.marker, size: set.markerSize });

/* ---------- drawing tools ---------- */
function tool(t) { map.setTool(t); for (const b of $('tools').querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', b.dataset.tool === t); hint(); }
$('tools').querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => tool(b.dataset.tool)));
$('roads').onchange = (e) => trip.setRoads(e.target.checked);
$('snap').onclick = () => trip.snapAll();
$('undo').onclick = () => trip.undo() || toast('Nothing to undo.');
$('clear').onclick = () => trip.clear();
function hint() {
  const n = trip.points.length;
  $('hint').textContent = mode !== 'plan' ? '' : map.tool === 'draw' ? (n ? 'Start on the last point to carry on from there.' : 'Hold and drag to draw your route. Scroll to zoom.') : n === 0 ? 'Click where the trip starts, or type it on the left.' : n === 1 ? 'Now click where you went next.' : '';
}
addEventListener('keydown', (e) => {
  if (e.target.matches?.('input[type=text]') || $('export').open) return;
  const k = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); if (mode === 'plan') trip.undo(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (mode === 'plan') { if (k === 'd') tool('draw'); if (k === 'c') tool('click'); if (k === 's') trip.snapAll(); }
  else if (k === ' ') { e.preventDefault(); player.toggle(); }
  else if ((k === 'arrowleft' || k === 'arrowright') && e.target.type !== 'range') { e.preventDefault(); player.step(k === 'arrowleft' ? -1 : 1); }
});

trip.addEventListener('change', () => {
  drawStops(); hint();
  const m = lineLength(trip.legs.flatMap((l) => l.line || []));
  $('roads').checked = trip.roads;
  $('snap').disabled = !trip.legs.length || trip.busy; $('snap').classList.toggle('now', trip.loose && !trip.busy); $('snap').lastElementChild.textContent = trip.busy ? 'Snapping…' : 'Snap to roads';
  $('length').textContent = trip.busy ? 'Finding the road…' : trip.points.length < 2 ? '' : m > 1e5 ? Math.round(m / 1000).toLocaleString('en') + ' km' : (m / 1000).toFixed(1) + ' km';
  $('go').disabled = mode === 'plan' && !trip.ready;
  store.set('trip', trip);
});

/* ---------- preview ---------- */
const player = {
  fl: null, world: null, f: 0, playing: false, job: 0,
  opts() { return { seconds: set.seconds, fps: set.fps, camera: set.camera, distance: DIST() }; },
  async open() {
    mode = 'view'; document.body.dataset.mode = mode;
    $('player').hidden = false; $('tools').hidden = true; $('back').hidden = false; $('map').style.visibility = 'hidden';
    $('go').textContent = 'Export'; $('go').disabled = true; drawStops(); hint();
    await document.fonts.load('600 20px Inter').catch(() => {});
    try { this.world ||= new World(); } catch { toast('This browser can’t draw 3D. Try Chrome.'); return this.close(); }
    this.fl = null; this.f = 0; this.fit(); await this.build(true);
  },
  close() {
    mode = 'plan'; document.body.dataset.mode = mode; this.playing = false; this.job++;
    $('player').hidden = true; $('tools').hidden = false; $('back').hidden = true; $('map').style.visibility = '';
    $('go').textContent = 'Preview'; $('go').disabled = !trip.ready; $('loading').hidden = true; drawStops(); hint();
  },
  async build(play) {
    const job = ++this.job, opts = this.opts(), at = this.fl ? this.f / this.fl.frames : 0;
    this.say('Planning the flight…');
    let fl;
    try { fl = await plan(trip, opts); } catch (e) { if (job !== this.job) return; console.error(e); this.say(''); toast(/same place/.test(e.message) ? e.message : 'The terrain didn’t load. Check your connection and try again.'); if (!this.fl) this.close(); return; }
    if (job !== this.job) return;
    this.fl = fl; this.made = JSON.stringify(opts); this.f = Math.round(at * fl.frames);
    $('seek').max = fl.frames; $('go').disabled = false;
    this.say('Loading the map…');
    for (const k of [0, 0.25, 0.5, 0.75, 1]) this.world.warm(fl.camera(Math.round(k * fl.frames))).catch(() => {});
    if (play) {
      await Promise.race([this.world.warm(fl.camera(this.f)).then(() => this.world.settle(fl.camera(this.f), 0.6)), new Promise((r) => setTimeout(r, 9000))]);
      if (job !== this.job || $('export').open) return;
      this.play();
    } else this.draw();
  },
  replan(ms = 180) { clearTimeout(this.timer); if (mode === 'view') this.timer = setTimeout(() => this.build(false), ms); },
  say(t) { $('loading').hidden = !t; $('loading').textContent = t; },
  fit() {
    const box = $('player'), s = getComputedStyle(box), w = box.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight), h = box.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom) - 50;
    const W = Math.max(240, Math.min(w, (h * 16) / 9)), H = (W * 9) / 16, c = $('view'), k = Math.min(devicePixelRatio || 1, 1920 / W);
    c.style.width = W + 'px'; c.style.height = H + 'px'; c.width = Math.round(W * k); c.height = Math.round(H * k);
    $('bar').style.width = W + 'px'; this.draw();
  },
  draw() {
    if (mode !== 'view' || !this.fl || !this.world || this.exporting) return;
    const { fl } = this, c = $('view'), g = (this.g ||= c.getContext('2d')), cam = fl.camera(this.f);
    this.world.size(c.width, c.height);
    const { list, share } = this.world.live(cam, 0.85);
    this.world.render(cam, list); g.drawImage(this.world.canvas, 0, 0);
    drawOverlay(g, fl, this.f, cam, c.width, c.height, look());
    $('seek').value = this.f; $('time').value = `${(this.f / fl.fps).toFixed(1)} / ${fl.seconds} s`;
    this.say(share < 0.97 ? 'Loading the map…' : '');
    if (share < 1 && !this.playing) { clearTimeout(this.again); this.again = setTimeout(() => this.draw(), 160); }
    return share;
  },
  play() {
    if (!this.fl) return;
    if (this.f >= this.fl.frames) this.f = 0;
    this.playing = true; this.icon();
    let last = performance.now(), pos = this.f;
    const run = (now) => {
      if (!this.playing || mode !== 'view') return;
      const fl = this.fl;
      if (this.fresh !== fl) { this.fresh = fl; pos = this.f; }
      pos += (Math.min(0.1, (now - last) / 1000)) * fl.fps; last = now;
      this.f = Math.min(fl.frames, Math.floor(pos));
      for (const k of [0.4, 0.9]) { const f = this.f + Math.round(k * fl.fps); if (f < fl.frames) this.world.pick(fl.camera(f), 0.85).forEach((t) => this.world.request(t)); }
      this.draw();
      if (this.f >= fl.frames) { this.playing = false; this.icon(); return; }
      requestAnimationFrame(run);
    };
    this.fresh = this.fl; requestAnimationFrame(run);
  },
  toggle() { if (this.playing) { this.playing = false; this.icon(); } else this.play(); },
  step(d) { this.playing = false; this.icon(); this.f = clamp(this.f + d, 0, this.fl?.frames ?? 0); this.draw(); },
  icon() { $('play').innerHTML = this.playing ? '<svg viewBox="0 0 20 20"><path d="M5 4h3.500v12H5zM11.500 4H15v12h-3.500z"/></svg>' : '<svg viewBox="0 0 20 20"><path d="M6 3.500v13l10.500-6.500z"/></svg>'; $('play').setAttribute('aria-label', this.playing ? 'Pause' : 'Play'); },
};
window.overland.player = player;
$('credit').textContent = CREDIT;
player.icon();
$('play').onclick = () => player.toggle();
$('view').onclick = () => player.toggle();
$('seek').oninput = (e) => { player.playing = false; player.icon(); player.f = +e.target.value; player.draw(); };
$('back').onclick = () => player.close();
$('go').onclick = () => (mode === 'plan' ? player.open() : openExport());
addEventListener('resize', () => { if (mode === 'view') player.fit(); closeMenu(); });

/* ---------- export ---------- */
const views = ['choose', 'working', 'done'], show = (v) => views.forEach((k) => ($(k).hidden = k !== v));
let ctl = null;
function openExport() { player.playing = false; player.icon(); if (!ctl) show('choose'); $('export').showModal(); }
$('size').onclick = (e) => { const v = e.target.closest('button')?.dataset.v; if (v) { set.size = +v; showSettings(); } };
$('fps').onclick = (e) => { const v = e.target.closest('button')?.dataset.v; if (v) { set.fps = +v; showSettings(); } };
$('cancel').onclick = () => ctl?.abort();
$('export').addEventListener('cancel', (e) => { if (ctl) e.preventDefault(); });
$('closeExport').onclick = (e) => { if (ctl) { e.preventDefault(); ctl.abort(); } };
$('export').addEventListener('close', () => { player.draw(); });
const title = () => { const n = trip.points.filter((p) => p.show && p.name).map((p) => p.name); const s = n.length > 1 ? `${n[0]} to ${n.at(-1)}` : n[0] || 'Route'; return s.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim() || 'Route'; };

// What the last Google export looked like, so its footage can be finished later, even after the route has changed.
let sent = store.get('google', null); // kept here too, in case the browser won't store it
const google = () => sent;
let last = null; // Google's video, kept so you can try another marker without finding it again
$('again').onclick = () => last && run('merge', last);
const remember = (name) => { sent = JSON.parse(JSON.stringify({ name, trip, opts: player.opts() })); store.set('google', sent); };

async function run(kind, dropped) {
  ctl = new AbortController(); const { signal } = ctl, height = set.size, width = (height * 16) / 9, t0 = performance.now();
  const doing = { clip: 'Drawing the route and marker', video: 'Making the video', merge: 'Adding the route and marker' }[kind];
  if (!$('export').open) $('export').showModal();
  show('working'); player.playing = false; player.icon(); player.exporting = true; $('workBar').value = 0; $('workText').textContent = kind === 'merge' ? 'Opening Google’s video…' : 'Planning the flight…';
  const onProgress = (p) => {
    $('workBar').value = p;
    const left = ((performance.now() - t0) / 1000) * (1 / Math.max(p, 0.001) - 1);
    $('workText').textContent = `${doing}… ${Math.round(p * 100)}%` + (p > 0.06 ? left > 90 ? `, about ${Math.round(left / 60)} min left` : `, about ${Math.max(5, Math.round(left / 5) * 5)} s left` : '');
  };
  try {
    let name = title(), files;
    if (kind === 'merge') {
      const footage = await openFootage(dropped), g = google();
      if (!g && !trip.ready) throw new Error('Open the route you exported first, then drop the video again.');
      const from = new Trip(); from.load(structuredClone(g ? g.trip : trip.toJSON()));
      const opts = g ? g.opts : { ...player.opts(), fps: footage.fps || set.fps, seconds: footage.seconds ? Math.round(footage.seconds) : set.seconds };
      const got = footage.seconds ?? footage.count / opts.fps;
      if (Math.abs(got - opts.seconds) > 0.6) throw new Error(`That video is ${got.toFixed(1)} s, but the route you exported is ${opts.seconds} s.`);
      await document.fonts.load('600 20px Inter').catch(() => {});
      if (g) name = g.name;
      files = [[await merge(await plan(from, opts), look(), footage, { signal, onProgress }), `${name} (Google Earth).mp4`]];
      last = dropped; $('again').hidden = false;
    } else {
      // The preview's flight is reused only if nothing changed since it was planned.
      const opts = player.opts(), made = JSON.stringify(opts), fl = player.fl && player.made === made ? player.fl : await plan(trip, opts);
      player.fl = fl; player.made = made; $('seek').max = fl.frames; player.f = Math.min(player.f, fl.frames);
      if (kind === 'earth') { files = [[espFile(fl, name, width, height), `${name}.esp`]]; remember(name); showWaiting(); }
      else if (kind === 'clip') files = [[await overlayMov(fl, look(), { width, height, signal, onProgress }), `${name} overlay.mov`]];
      else files = [[await video(fl, look(), player.world, { width, height, signal, onProgress }), `${name}.mp4`]];
    }
    finish(kind, files, width, height);
  } catch (e) {
    show('choose');
    if (e.name !== 'AbortError') { console.error(e); if (mode === 'plan') $('export').close(); toast(e.message?.length < 120 ? e.message : 'The export stopped. Try again at 1080p.'); }
    else if (mode === 'plan') $('export').close();
  } finally { ctl = null; player.exporting = false; player.draw(); }
}
$('doEarth').onclick = () => run('earth'); $('doVideo').onclick = () => run('video');

function finish(kind, files, w, h) {
  const d = $('done'); d.replaceChildren();
  const p = (html) => { const e = document.createElement('div'); e.innerHTML = html; d.append(...e.childNodes); };
  if (kind === 'earth') {
    p(`<p>The project file is in your downloads.</p><ol>
    <li>Open <a href="https://earth.google.com/studio/" target="_blank" rel="noopener">Google Earth Studio</a> in Chrome and drag the <b>.esp</b> file in. The first time, Google asks you to request access.</li>
    <li>Press <b>Render</b>, choose <b>Video (.mp4)</b> and keep the size at ${w} × ${h}. Google’s video shows only the map.</li>
    <li>Drop that video here. Overland adds the route, names and marker.</li></ol>
    <label class="drop"><input type="file" accept="video/*,image/jpeg,image/png" multiple><b>Drop Google’s video here</b><span>Or click to choose it. You can close this and come back later.</span></label>`);
  } else if (kind === 'merge') p('<p>Your video is in your downloads, with the route and marker on it.</p><p>Want a different marker or color? Close this, change it on the left, then press <b>Use the last video again</b>.</p><p><small>Leave Google’s credit in the corner. Google asks for it in published videos.</small></p>');
  else if (kind === 'clip') p('<p>The transparent clip is in your downloads.</p><p><small>Put it on the track above Google’s video, starting on the same frame.</small></p>');
  else p('<p>Your video is in your downloads.</p><p><small>Keep the small map credit in the corner. The satellite pictures are free for non-commercial use.</small></p>');
  const box = document.createElement('div'); box.className = 'files';
  const button = (text, fn) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = text; x.onclick = fn; box.append(x); };
  for (const [b, n] of files) button(`Save ${n.split('.').at(-1)} again (${b.size > 1e6 ? Math.round(b.size / 1e6) + ' MB' : Math.ceil(b.size / 1e3) + ' KB'})`, () => save(b, n));
  if (kind === 'earth') button('Make a transparent clip instead', () => run('clip'));
  d.append(box); show('done'); if (!$('export').open) $('export').showModal();
  window.overland.files = files;
  files.forEach(([b, n]) => save(b, n));
}

/* ---------- Google's footage coming back ---------- */
function showWaiting() { $('waiting').hidden = !google(); }
document.addEventListener('change', (e) => { if (e.target.matches?.('.drop input') && e.target.files.length) { const f = [...e.target.files]; e.target.value = ''; run('merge', f); } });
// A video, a set of pictures or a whole folder can be dropped anywhere on the page.
async function unpack(items) {
  const out = [], walk = async (en) => {
    if (en.isFile) out.push(await new Promise((r, j) => en.file(r, j)));
    else if (en.isDirectory) { const rd = en.createReader(); for (let list; (list = await new Promise((r, j) => rd.readEntries(r, j))).length;) for (const c of list) await walk(c); }
  };
  for (const en of [...items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean)) await walk(en);
  return out;
}
const isFiles = (e) => e.dataTransfer?.types.includes('Files');
addEventListener('dragover', (e) => { if (isFiles(e)) { e.preventDefault(); document.body.classList.add('dragging'); } });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
addEventListener('drop', async (e) => { if (!isFiles(e)) return; e.preventDefault(); document.body.classList.remove('dragging'); if (ctl) return; const plain = [...e.dataTransfer.files], all = await unpack(e.dataTransfer.items).catch(() => []); run('merge', all.length ? all : plain); });

/* ---------- start ---------- */
showSettings(); showWaiting(); tool('click');
const saved = store.get('trip', null);
if (saved?.points?.length) { trip.load(saved); map.fit(false); } else { drawStops(); hint(); }
