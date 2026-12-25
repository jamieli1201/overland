import { Trip } from '../src/route.js'; import { plan } from '../src/flight.js'; import { project, ecef, lineLength } from '../src/geo.js'; import { earthStudio } from '../src/esp.js';
window.stress = async (cases) => {
  const out = [];
  for (const [name, stops, o, roads] of cases) {
    const t = new Trip(); t.roads = roads !== false; let note = ''; t.addEventListener('note', (e) => (note = e.detail));
    for (const [x, y] of stops) t.append(x, y, { name: 'S', typed: true });
    while (t.busy) await new Promise((r) => setTimeout(r, 20));
    try {
      const fl = await plan(t, { fps: 30, seconds: 12, camera: 'follow', distance: 1, ...o });
      let minX = 9, maxX = -9, minY = 9, maxY = -9, clear = 1e9, jerk = 0, nan = 0, prev, pv;
      for (let f = 0; f <= fl.frames; f += 1) {
        const c = fl.camera(f), p = fl.at(fl.progress(f)), q = project(c, ecef(...p));
        if (![...q, ...c.pos].every(Number.isFinite)) nan++;
        minX = Math.min(minX, q[0]); maxX = Math.max(maxX, q[0]); minY = Math.min(minY, q[1]); maxY = Math.max(maxY, q[1]);
        clear = Math.min(clear, (c.from[2] - fl.ground.at(c.from[0], c.from[1])) / c.range);
        if (prev) { const v = Math.acos(Math.min(1, c.fwd[0] * prev[0] + c.fwd[1] * prev[1] + c.fwd[2] * prev[2])) * 57.3 * 30; jerk = Math.max(jerk, v); } prev = c.fwd;
      }
      const esp = JSON.parse(earthStudio(fl, { name, width: 3840, height: 2160 })), ok = !/null|NaN/.test(JSON.stringify(esp.scenes[0].attributes[0]));
      out.push([name, `${Math.round(fl.L / 1000)}km range ${Math.round(fl.range / 100) / 10}km z${fl.ground.z}`, `arrow x ${minX.toFixed(2)}-${maxX.toFixed(2)} y ${minY.toFixed(2)}-${maxY.toFixed(2)}`, `clear ${clear.toFixed(2)}`, `turn max ${jerk.toFixed(1)}deg/s`, nan ? 'NAN ' + nan : '', ok ? '' : 'BAD ESP', note].filter(Boolean).join(' | '));
    } catch (e) { out.push([name, 'THREW ' + e.message, note].join(' | ')); }
  }
  return out;
};
