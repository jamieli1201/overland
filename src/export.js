// The two ways out: a finished video made here, or a Google Earth Studio project plus a transparent overlay.
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, canEncodeVideo } from 'mediabunny';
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

export async function video(fl, look, world, { width, height, signal, onProgress }) {
  const px = width * height, bitrate = Math.round((px / (3840 * 2160)) * (fl.fps > 30 ? 110e6 : 75e6));
  let codec = null;
  for (const c of ['avc', 'hevc']) if (!codec && await canEncodeVideo(c, { width, height, bitrate })) codec = c;
  if (!codec) throw new Error('This browser can’t write video at this size. Try 1080p, or use Chrome.');
  const g = canvas(width, height), source = new CanvasSource(g.canvas, { codec, bitrate, keyFrameInterval: 1 }), target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  output.addVideoTrack(source, { frameRate: fl.fps });
  await output.start();
  world.size(width, height);
  try {
    for (let f = 0; f < fl.frames; f++) {
      stopIf(signal);
      const cam = fl.camera(f);
      // Fetch what the next second needs while this frame is drawn.
      if (f % 6 === 0) for (const k of [12, 24, 36]) if (f + k < fl.frames) world.pick(fl.camera(f + k)).forEach((t) => world.request(t));
      world.render(cam, await world.settle(cam));
      g.drawImage(world.canvas, 0, 0);
      drawOverlay(g, fl, f, cam, width, height, look);
      credit(g, width, height);
      await source.add(f / fl.fps, 1 / fl.fps);
      onProgress?.((f + 1) / fl.frames);
      if (f % 3 === 0) await breathe();
    }
    await output.finalize();
  } catch (e) { await output.cancel().catch(() => {}); throw e; }
  return new Blob([target.buffer], { type: 'video/mp4' });
}

export function save(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 6e5);
}
