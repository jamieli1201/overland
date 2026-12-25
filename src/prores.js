// ProRes 4444 encoder with alpha, following SMPTE RDD 36. Input is straight RGBA, 8 bits.
const SCAN = [0, 1, 8, 9, 2, 3, 10, 11, 16, 17, 24, 25, 18, 19, 26, 27, 4, 5, 12, 20, 13, 6, 7, 14, 21, 28, 29, 22, 15, 23, 30, 31, 32, 33, 40, 48, 41, 34, 35, 42, 49, 56, 57, 50, 43, 36, 37, 44, 51, 58, 59, 52, 45, 38, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const DC = [0x04, 0x28, 0x28, 0x4d, 0x4d, 0x70, 0x70];
const RUN = [0x06, 0x06, 0x05, 0x05, 0x04, 0x29, 0x29, 0x29, 0x29, 0x28, 0x28, 0x28, 0x28, 0x28, 0x28, 0x4c];
const LEVEL = [0x04, 0x0a, 0x05, 0x06, 0x04, 0x28, 0x28, 0x28, 0x28, 0x4c];
const W = 4, MBS = 8;

const COS = new Float32Array(64);
for (let u = 0; u < 8; u++) for (let x = 0; x < 8; x++) COS[u * 8 + x] = Math.cos(((2 * x + 1) * u * Math.PI) / 16) * (u ? 0.5 : Math.SQRT1_2 / 2);
const tmp = new Float32Array(64);
function dct(b, o) {
  for (let y = 0; y < 8; y++) for (let u = 0; u < 8; u++) {
    let s = 0;
    for (let x = 0; x < 8; x++) s += b[o + y * 8 + x] * COS[u * 8 + x];
    tmp[y * 8 + u] = s;
  }
  for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) {
    let s = 0;
    for (let y = 0; y < 8; y++) s += tmp[y * 8 + u] * COS[v * 8 + y];
    b[o + v * 8 + u] = s;
  }
}
class Bits {
  constructor(buf, pos) { this.b = buf; this.p = pos; this.v = 0; this.n = 0; }
  put(n, v) {
    while (n > 0) {
      const k = Math.min(n, 8 - this.n);
      this.v = (this.v << k) | ((v >>> (n - k)) & ((1 << k) - 1));
      this.n += k; n -= k;
      if (this.n === 8) { this.b[this.p++] = this.v; this.v = 0; this.n = 0; }
    }
  }
  flush() { if (this.n) this.put(8 - this.n, 0); return this.p; }
  code(cb, val) {
    const sw = (cb & 3) + 1, rice = cb >> 5, exp = (cb >> 2) & 7, lim = sw << rice;
    if (val >= lim) {
      val -= lim - (1 << exp);
      const e = 31 - Math.clz32(val);
      this.put(e - exp + sw, 0); this.put(e + 1, val);
    } else {
      const e = val >> rice;
      if (e) this.put(e, 0);
      this.put(1, 1);
      if (rice) this.put(rice, val & ((1 << rice) - 1));
    }
  }
}
const zig = (x) => (x << 1) ^ (x >> 31);

export class ProRes {
  constructor(width, height, q = 3) {
    Object.assign(this, { width, height, q });
    this.mw = Math.ceil(width / 16); this.mh = Math.ceil(height / 16);
    this.slices = [];
    for (let x = 0; x < this.mw;) { let n = MBS; while (n > this.mw - x) n >>= 1; this.slices.push([x, n]); x += n; }
    this.out = new Uint8Array(width * height * 5 + 1e6);
    this.bl = [0, 1, 2].map(() => new Float32Array(MBS * 256));
    this.on = [0, 1, 2].map(() => new Uint8Array(MBS * 4));
    this.al = new Uint16Array(MBS * 256);
    this.lv = new Int32Array(MBS * 256);
  }
  plane(bits, b, on, n) {
    // Coefficients: DC first, then every AC position across all blocks of the slice.
    const k = 4 / (W * this.q), lv = this.lv, count = n * 4;
    let any = false;
    for (let i = 0; i < count; i++) {
      const o = i * 64;
      if (on[i]) { dct(b, o); any = true; for (let j = 0; j < 64; j++) lv[o + j] = Math.round(b[o + j] * k); }
      else { lv[o] = Math.round(b[o] * 8 * k); for (let j = 1; j < 64; j++) lv[o + j] = 0; }
    }
    let prev = lv[0], sign = 0, cb = 5;
    bits.code(0xb8, zig(prev));
    for (let i = 1; i < count; i++) {
      const d = lv[i * 64], delta = d - prev, ns = delta >> 31, c = zig((delta ^ sign) - sign);
      bits.code(DC[cb], c);
      cb = Math.min(c, 6); sign = ns; prev = d;
    }
    if (any) {
      let pr = 4, pl = 2, run = 0;
      for (let i = 1; i < 64; i++) for (let o = SCAN[i]; o < count * 64; o += 64) {
        const l = lv[o];
        if (l) {
          const a = l < 0 ? -l : l;
          bits.code(RUN[pr], run); bits.code(LEVEL[pl], a - 1); bits.put(1, l < 0 ? 1 : 0);
          pr = run < 15 ? run : 15; pl = a < 9 ? a : 9; run = 0;
        } else run++;
      }
    }
    return bits.flush();
  }
  alpha(bits, n) {
    const a = this.al, count = n * 256;
    const diff = (cur, prev) => {
      let d = (cur - prev) & 0xffff;
      if (d >= 65536 - 64) d -= 65536;
      if (d < -64 || d > 64 || !d) { bits.put(1, 1); bits.put(16, d & 0xffff); }
      else { bits.put(1, 0); bits.put(6, Math.abs(d) - 1); bits.put(1, d < 0 ? 1 : 0); }
    };
    const runs = (r) => { if (r) { bits.put(1, 0); if (r < 16) bits.put(4, r); else bits.put(15, r); } else bits.put(1, 1); };
    let prev = a[0], run = 0;
    diff(prev, 0xffff);
    for (let i = 1; i < count; i++) { const c = a[i]; if (c !== prev) { runs(run); diff(c, prev); prev = c; run = 0; } else run++; }
    runs(run);
    return bits.flush();
  }
  // Fills one 8x8 block of each plane. Clear pixels borrow the colour next to them so edges stay clean.
  block(px, x0, y0, i) {
    const { width: w, height: h } = this, [Y, U, V] = this.bl, o = i * 64;
    let first = -1, same = true, r = 0, g = 0, b = 0, c = 0;
    if (x0 >= w || y0 >= h) { x0 = Math.min(x0, w - 1); y0 = Math.min(y0, h - 1); }
    for (let y = 0; y < 8; y++) {
      let p = (Math.min(y0 + y, h - 1) * w + x0) * 4;
      for (let x = 0; x < 8; x++) {
        if (px[p + 3]) { r += px[p]; g += px[p + 1]; b += px[p + 2]; c++; }
        if (x0 + x < w - 1) p += 4;
      }
    }
    if (!c) { Y[o] = 64 - 512; U[o] = 0; V[o] = 0; this.on[0][i] = this.on[1][i] = this.on[2][i] = 0; return; }
    r /= c; g /= c; b /= c;
    for (let y = 0; y < 8; y++) {
      let p = (Math.min(y0 + y, h - 1) * w + x0) * 4;
      for (let x = 0; x < 8; x++) {
        const v = px[p + 3], R = v ? px[p] : r, G = v ? px[p + 1] : g, B = v ? px[p + 2] : b, k = o + y * 8 + x;
        const l = 0.2126 * R + 0.7152 * G + 0.0722 * B;
        Y[k] = 64 + l * (876 / 255) - 512;
        U[k] = ((B - l) / 1.8556) * (896 / 255);
        V[k] = ((R - l) / 1.5748) * (896 / 255);
        if (x0 + x < w - 1) p += 4;
      }
    }
    this.on[0][i] = this.on[1][i] = this.on[2][i] = 1;
  }
  encode(px) {
    const { out, mw, mh, width: w, height: h } = this, dv = new DataView(out.buffer);
    let p = 0;
    const u8 = (v) => { out[p++] = v; }, u16 = (v) => { dv.setUint16(p, v); p += 2; }, u32 = (v) => { dv.setUint32(p, v); p += 4; };
    const str = (s) => { for (const c of s) u8(c.charCodeAt(0)); };
    u32(0); str('icpf');
    u16(148); u16(1); str('apl0'); u16(w); u16(h);
    u8(0xc0); u8(0); u8(1); u8(1); u8(1); u8(2); u8(0); u8(3); // 4:4:4, progressive, Rec.709, 16-bit alpha
    for (let i = 0; i < 128; i++) u8(W);
    const pic = p, count = this.slices.length * mh;
    u8(0x40); u32(0); u16(count); u8(3 << 4);
    let seek = p;
    p += count * 2;
    const ORDER_C = [0, 2, 1, 3];
    for (let my = 0; my < mh; my++) for (const [mx, n] of this.slices) {
      const start = p, y0 = my * 16;
      for (let m = 0; m < n; m++) for (let k = 0; k < 4; k++) this.block(px, (mx + m) * 16 + (k & 1) * 8, y0 + (k >> 1) * 8, m * 4 + k);
      // Colour blocks run down each macroblock first, luma blocks run across.
      for (const c of [1, 2]) for (let m = 0; m < n; m++) {
        const B = this.bl[c], a = m * 256 + 64, b = m * 256 + 128, t = B.slice(a, a + 64);
        B.copyWithin(a, b, b + 64); B.set(t, b);
        const on = this.on[c], s = on[m * 4 + 1]; on[m * 4 + 1] = on[m * 4 + 2]; on[m * 4 + 2] = s;
      }
      const row = n * 16;
      for (let y = 0; y < 16; y++) {
        const yy = Math.min(y0 + y, h - 1) * w;
        for (let x = 0; x < row; x++) this.al[y * row + x] = px[(yy + Math.min(mx * 16 + x, w - 1)) * 4 + 3] * 257;
      }
      u8(8 << 3); u8(this.q); const sizes = p; p += 6;
      for (let c = 0; c < 3; c++) { const s = p; p = this.plane(new Bits(out, p), this.bl[c], this.on[c], n); dv.setUint16(sizes + c * 2, p - s); }
      p = this.alpha(new Bits(out, p), n);
      dv.setUint16(seek, p - start); seek += 2;
    }
    dv.setUint32(pic + 1, p - pic);
    dv.setUint32(0, p);
    return out.slice(0, p);
  }
}
