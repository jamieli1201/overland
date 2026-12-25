// A minimal QuickTime file around ProRes frames.
const enc = new TextEncoder();
function bytes(parts) {
  const list = parts.map((p) => (typeof p === 'string' ? enc.encode(p) : p instanceof Uint8Array ? p : Uint8Array.from(p)));
  const out = new Uint8Array(list.reduce((a, b) => a + b.length, 0));
  let o = 0;
  for (const l of list) { out.set(l, o); o += l.length; }
  return out;
}
const u16 = (v) => [(v >> 8) & 255, v & 255], u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const u64 = (v) => [...u32(Math.floor(v / 2 ** 32)), ...u32(v >>> 0)];
const box = (type, ...parts) => { const b = bytes(parts); return bytes([u32(b.length + 8), type, b]); };
const z = (n) => new Uint8Array(n);
const MATRIX = [1, 0, 0, 0, 1, 0, 0, 0, 0x4000].flatMap((v, i) => u32(i === 8 ? 0x40000000 : v * 65536));

export function mov(frames, { width, height, fps }) {
  const scale = fps * 100, delta = 100, n = frames.length, dur = n * delta;
  const ftyp = box('ftyp', 'qt  ', u32(0x20050300), 'qt  ');
  const size = frames.reduce((a, f) => a + (f.size ?? f.length), 0);
  const head = bytes([u32(1), 'mdat', u64(size + 16)]);
  let off = ftyp.length + head.length;
  const co = [], sz = [];
  for (const f of frames) { const s = f.size ?? f.length; co.push(u64(off)); sz.push(u32(s)); off += s; }
  const entry = box('ap4h', z(6), u16(1), u16(0), u16(0), 'appl', u32(0), u32(1023), u16(width), u16(height), u32(72 << 16), u32(72 << 16), u32(0), u16(1),
    [19], 'Apple ProRes 4444  ', z(12), u16(32), u16(0xffff),
    box('fiel', [1, 0]), box('colr', 'nclc', u16(1), u16(1), u16(1)), box('pasp', u32(1), u32(1)));
  const stbl = box('stbl', box('stsd', u32(0), u32(1), entry), box('stts', u32(0), u32(1), u32(n), u32(delta)), box('stsc', u32(0), u32(1), u32(1), u32(1), u32(1)),
    box('stsz', u32(0), u32(0), u32(n), ...sz), box('co64', u32(0), u32(n), ...co));
  const hdlr = (a, b, name) => box('hdlr', u32(0), a, b, 'appl', z(8), [name.length], name);
  const moov = box('moov',
    box('mvhd', u32(0), z(8), u32(scale), u32(dur), u32(65536), u16(256), z(10), MATRIX, z(24), u32(2)),
    box('trak', box('tkhd', u32(15), z(8), u32(1), u32(0), u32(dur), z(8), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(width * 65536), u32(height * 65536)),
      box('edts', box('elst', u32(0), u32(1), u32(dur), u32(0), u32(65536))),
      box('mdia', box('mdhd', u32(0), z(8), u32(scale), u32(dur), u16(0), u16(0)), hdlr('mhlr', 'vide', 'Video'),
        box('minf', box('vmhd', u32(1), u16(0x40), u16(0x8000), u16(0x8000), u16(0x8000)), hdlr('dhlr', 'url ', 'Data'), box('dinf', box('dref', u32(0), u32(1), box('url ', u32(1)))), stbl))));
  return new Blob([ftyp, head, ...frames, moov], { type: 'video/quicktime' });
}
