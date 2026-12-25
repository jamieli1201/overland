import { Arrow } from '../src/arrow.js'; import { lookAt, ecef } from '../src/geo.js';
window.sheet = (cells, size, color) => {
  const a = new Arrow(), c = document.body.appendChild(document.createElement('canvas')), W = 640, H = 360, cols = 3; c.width = W * cols; c.height = H * Math.ceil(cells.length / cols);
  const g = c.getContext('2d'); g.fillStyle = '#7d7257'; g.fillRect(0, 0, c.width, c.height);
  cells.forEach(([hd, pitch, bank], i) => {
    const p = pitch * Math.PI / 180, d = 50000, cam = lookAt([90, 29 - (d * Math.cos(p)) / 110900, 4000 + d * Math.sin(p)], [90, 29, 4000], 35, 16 / 9);
    const b = a.draw(cam, { lng: 90, lat: 29, pos: ecef(90, 29, 4000) }, W, H, { heading: hd, bank: bank || 0, size, color });
    g.save(); g.beginPath(); g.rect((i % cols) * W, Math.floor(i / cols) * H, W, H); g.clip(); g.drawImage(a.canvas, (i % cols) * W + b.x, Math.floor(i / cols) * H + b.y); g.restore();
  });
};
