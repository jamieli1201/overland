// The two ways out: a finished video made here, or a Google Earth Studio project plus a transparent overlay.
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, canEncodeVideo, Input, BlobSource, MP4, QTFF, WEBM, VideoSampleSink } from 'mediabunny';
import { drawOverlay } from './overlay.js';
import { earthStudio } from './esp.js';
import { mov } from './mov.js';
import { CREDIT } from './services.js';

const canvas = (w, h, opts) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d', opts); };
const breathe = () => new Promise((r) => setTimeout(r));
const stopIf = (s) => { if (s.aborted) throw new DOMException('Stopped', 'AbortError'); };

export function espFile(fl, name, width, height) { return new Blob([earthStudio(fl, { name, width, height })], { type: 'application/json' }); }

// Transparent ProRes 4444: frames are drawn here and compressed by a pool of workers.
export async function overlayMov(fl, look, { width, height, signal, onProgress }) {
  const url = URL.createObjectURL(new Blob([PRORES_WORKER], { type: 'text/javascript' }));
  const pool = Array.from({ length: Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 2)) }, () => new Worker(url));
  const g = canvas(width, height, { willReadFrequently: true }), out = new Array(fl.frames), free = [...pool], waiting = [];
  let done = 0, fail = null;
  const job = (f, data) => new Promise((res, rej) => {
    const w = free.pop();
    w.onmessage = (e) => { out[f] = new Blob([e.data]); free.push(w); onProgress?.(++done / fl.frames); waiting.shift()?.(); res(); };
    w.onerror = (e) => { rej(new Error(e.message || 'The encoder stopped')); waiting.shift()?.(); };
    w.postMessage({ width, height, data }, [data]);
  });
  try {
    const all = [];
    for (let f = 0; f < fl.frames; f++) {
      stopIf(signal); if (fail) throw fail;
      if (!free.length) await new Promise((r) => waiting.push(r));
      if (fail) throw fail;
      g.clearRect(0, 0, width, height);
      drawOverlay(g, fl, f, fl.camera(f), width, height, look);
      all.push(job(f, g.getImageData(0, 0, width, height).data.buffer).catch((e) => { fail = e; }));
      if (f % 4 === 0) await breathe();
    }
    await Promise.all(all);
    if (fail) throw fail;
    return mov(out, { width, height, fps: fl.fps });
  } finally { pool.forEach((w) => w.terminate()); URL.revokeObjectURL(url); }
}

export function credit(g, W, H) {
  g.save(); g.font = `500 ${H * 0.0115}px Inter, system-ui, sans-serif`; g.textAlign = 'right'; g.textBaseline = 'alphabetic';
  g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = H * 0.004; g.fillStyle = 'rgba(255,255,255,.82)'; g.fillText(CREDIT, W - H * 0.018, H - H * 0.016); g.restore();
}

// An MP4 that takes one drawn canvas after another.
async function writer(width, height, fps) {
  const bitrate = Math.round(((width * height) / (3840 * 2160)) * (fps > 30 ? 110e6 : 75e6));
  let codec = null;
  for (const c of ['avc', 'hevc']) if (!codec && await canEncodeVideo(c, { width, height, bitrate })) codec = c;
  if (!codec) throw new Error('This browser can’t write video at this size. Try 1080p, or use Chrome.');
  const g = canvas(width, height), source = new CanvasSource(g.canvas, { codec, bitrate, keyFrameInterval: 1 }), target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();
  let n = 0;
  return {
    g, add: () => source.add(n++ / fps, 1 / fps),
    async end() { await output.finalize(); return new Blob([target.buffer], { type: 'video/mp4' }); },
    stop: () => output.cancel().catch(() => {}),
  };
}

export async function video(fl, look, world, { width, height, signal, onProgress }) {
  const out = await writer(width, height, fl.fps), { g } = out;
  world.size(width, height);
  world.retry();
  try {
    for (let f = 0; f < fl.frames; f++) {
      stopIf(signal);
      const cam = fl.camera(f);
      // Fetch what the next second needs while this frame is drawn.
      if (f % 6 === 0) for (const k of [12, 24, 36]) if (f + k < fl.frames) world.pick(fl.camera(f + k)).forEach((t) => world.request(t));
      let list = await world.settle(cam);
      if (list.some((t) => t.soft) && world.retry()) list = await world.settle(cam);
      world.render(cam, list);
      g.drawImage(world.canvas, 0, 0);
      drawOverlay(g, fl, f, cam, width, height, look);
      credit(g, width, height);
      await out.add();
      onProgress?.((f + 1) / fl.frames);
      if (f % 3 === 0) await breathe();
    }
    return await out.end();
  } catch (e) { await out.stop(); throw e; }
}

// Opens what Earth Studio gave back: an MP4, or a folder of numbered pictures.
export async function openFootage(files) {
  const clip = files.find((f) => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm)$/i.test(f.name));
  if (clip) {
    let track, stats;
    try {
      const input = new Input({ source: new BlobSource(clip), formats: [MP4, QTFF, WEBM] });
      track = await input.getPrimaryVideoTrack();
      stats = await track.computePacketStats();
    } catch { throw new Error('That video couldn’t be opened. Use the MP4 from Earth Studio.'); }
    if (!(await track.canDecode())) throw new Error('This browser can’t play that video. Use the MP4 from Earth Studio, in Chrome.');
    const fps = [24, 25, 30, 50, 60].reduce((a, b) => (Math.abs(b - stats.averagePacketRate) < Math.abs(a - stats.averagePacketRate) ? b : a));
    return {
      width: track.displayWidth, height: track.displayHeight, fps, count: stats.packetCount, seconds: stats.packetCount / stats.averagePacketRate,
      async *frames() { let t0 = null; for await (const s of new VideoSampleSink(track).samples()) { t0 ??= s.timestamp; try { yield { time: s.timestamp - t0, draw: (g, w, h) => s.draw(g, 0, 0, w, h) }; } finally { s.close(); } } },
    };
  }
  const pics = files.filter((f) => /\.(jpe?g|png)$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  if (pics.length < 2) throw new Error('Drop the MP4 from Earth Studio, or its folder of pictures.');
  const first = await createImageBitmap(pics[0]);
  return {
    width: first.width, height: first.height, fps: null, count: pics.length, seconds: null,
    async *frames(fps) { for (let i = 0; i < pics.length; i++) { const b = i ? await createImageBitmap(pics[i]) : first; try { yield { time: i / fps, draw: (g, w, h) => g.drawImage(b, 0, 0, w, h) }; } finally { b.close(); } } },
  };
}

// Puts the route, names and arrow onto Google's footage, frame by frame.
export async function merge(fl, look, footage, { signal, onProgress }) {
  const width = footage.width & ~1, height = footage.height & ~1, fps = footage.fps || fl.fps, out = await writer(width, height, fps), { g } = out;
  try {
    let n = 0;
    for await (const s of footage.frames(fl.fps)) {
      stopIf(signal);
      const f = Math.min(fl.frames, Math.round(s.time * fl.fps)), cam = { ...fl.camera(f), aspect: width / height };
      s.draw(g, width, height);
      drawOverlay(g, fl, f, cam, width, height, look);
      await out.add();
      onProgress?.(++n / footage.count);
      if (n % 3 === 0) await breathe();
    }
    return await out.end();
  } catch (e) { await out.stop(); throw e; }
}

export function save(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 6e5);
}
