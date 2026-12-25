import { ProRes } from './prores.js';
let enc;
onmessage = (e) => {
  const { width, height, data } = e.data;
  if (!enc || enc.width !== width || enc.height !== height) enc = new ProRes(width, height);
  const out = enc.encode(new Uint8ClampedArray(data));
  postMessage(out.buffer, [out.buffer]);
};
