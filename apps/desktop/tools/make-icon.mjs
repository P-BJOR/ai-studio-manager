// Draws the app icon (original artwork, ADR-034) as a 256 × 256 PNG with no dependencies:
// a dark rounded tile, a white horseshoe studio seen from above (HQ at the top) and a pink fountain
// in the courtyard. Run: node apps/desktop/tools/make-icon.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const S = 256;
const px = new Uint8Array(S * S * 4);

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
function blend(x, y, rgb, alpha) {
  if (x < 0 || y < 0 || x >= S || y >= S || alpha <= 0) return;
  const i = (y * S + x) * 4;
  const a0 = px[i + 3] / 255;
  const a = alpha + a0 * (1 - alpha);
  for (let k = 0; k < 3; k++) px[i + k] = Math.round((rgb[k] * alpha + px[i + k] * a0 * (1 - alpha)) / (a || 1));
  px[i + 3] = Math.round(a * 255);
}

/** Signed distance to a rounded rectangle centred at (cx, cy). */
function roundRect(x, y, cx, cy, hw, hh, r) {
  const dx = Math.abs(x - cx) - (hw - r);
  const dy = Math.abs(y - cy) - (hh - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function shape(sd, rgb) {
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const d = sd(x + 0.5, y + 0.5);
      blend(x, y, rgb, Math.min(1, Math.max(0, 0.5 - d)));
    }
  }
}

// Background tile with a vertical gradient.
for (let y = 0; y < S; y++) {
  const c = mix([30, 41, 59], [7, 10, 18], y / S);
  for (let x = 0; x < S; x++) {
    const d = roundRect(x + 0.5, y + 0.5, 128, 128, 120, 120, 46);
    blend(x, y, c, Math.min(1, Math.max(0, 0.5 - d)));
  }
}
const WHITE = [244, 245, 247];
const CYAN = [34, 211, 238];
const PINK = [244, 164, 193];
// Horseshoe: HQ base at the top, two arms going down.
shape((x, y) => roundRect(x, y, 128, 74, 78, 20, 8), WHITE);
shape((x, y) => roundRect(x, y, 66, 132, 16, 70, 8), WHITE);
shape((x, y) => roundRect(x, y, 190, 132, 16, 70, 8), WHITE);
// Studio-colour trim under the HQ base.
shape((x, y) => roundRect(x, y, 128, 98, 46, 3, 3), CYAN);
// Fountain in the courtyard park.
shape((x, y) => Math.hypot(x - 128, y - 150) - 26, PINK);
shape((x, y) => Math.hypot(x - 128, y - 150) - 12, [255, 240, 246]);

function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const out = new URL('../resources/icon.png', import.meta.url);
writeFileSync(out, png(S, S, px));
console.log(`icon written: ${out.pathname}`);
