// TieDown adapters for 2Dope beta codecs at 002ae6d608b12e134b10eceddebd3894696c4a75.

// ../2Dope/beta/src/io/gifdecode.ts
var MAX_SIDE = 4096;
var MAX_FRAMES = 600;
function lzw(data, minSize, count) {
  const out = new Uint8Array(count);
  const clear = 1 << minSize, eoi = clear + 1;
  const prefix = new Int16Array(4096), suffix = new Uint8Array(4096), lengths = new Uint16Array(4096);
  for (let i = 0; i < clear; i++) {
    prefix[i] = -1;
    suffix[i] = i;
    lengths[i] = 1;
  }
  let size = minSize + 1, next = eoi + 1, prev = -1, o = 0;
  let bits = 0, acc = 0, p = 0;
  const stack = new Uint8Array(4096);
  while (o < count) {
    while (bits < size) {
      if (p >= data.length) return out;
      acc |= data[p++] << bits;
      bits += 8;
    }
    const code = acc & (1 << size) - 1;
    acc >>>= size;
    bits -= size;
    if (code === clear) {
      size = minSize + 1;
      next = eoi + 1;
      prev = -1;
      continue;
    }
    if (code === eoi) break;
    let c = code, first;
    if (code >= next) {
      if (prev < 0) break;
      c = prev;
    }
    let sp = 0;
    while (c >= clear) {
      stack[sp++] = suffix[c];
      c = prefix[c];
      if (sp >= 4096) return out;
    }
    first = c;
    stack[sp++] = c;
    if (code >= next) {
      for (let i = sp - 1; i >= 0 && o < count; i--) out[o++] = stack[i];
      if (o < count) out[o++] = first;
    } else for (let i = sp - 1; i >= 0 && o < count; i--) out[o++] = stack[i];
    if (prev >= 0 && next < 4096) {
      prefix[next] = prev;
      suffix[next] = first;
      lengths[next] = lengths[prev] + 1;
      next++;
      if (next === 1 << size && size < 12) size++;
    }
    prev = code;
  }
  return out;
}
function decodeGif(bytes, pixelBudget = Infinity) {
  const sig = String.fromCharCode(...bytes.subarray(0, 6));
  if (sig !== "GIF87a" && sig !== "GIF89a") throw new Error("not a GIF");
  const u16 = (i) => bytes[i] | bytes[i + 1] << 8;
  const width = u16(6), height = u16(8);
  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE) throw new Error("this GIF is too big");
  const flags = bytes[10];
  let p = 13;
  let global = null;
  if (flags & 128) {
    const n = 3 * (1 << (flags & 7) + 1);
    global = bytes.subarray(p, p + n);
    p += n;
  }
  const canvas = new Uint8ClampedArray(width * height * 4);
  const frames = [];
  let delay = 10, transIndex = -1, disposal = 0;
  let restore = null;
  let lastRect = null, lastDisposal = 0;
  const subBlocks = () => {
    const parts = [];
    let total = 0;
    while (p < bytes.length) {
      const n = bytes[p++];
      if (!n) break;
      parts.push(bytes.subarray(p, p + n));
      total += n;
      p += n;
    }
    const out = new Uint8Array(total);
    let o = 0;
    for (const b of parts) {
      out.set(b, o);
      o += b.length;
    }
    return out;
  };
  while (p < bytes.length) {
    const b = bytes[p++];
    if (b === 59) break;
    if (b === 33) {
      const label = bytes[p++];
      if (label === 249 && bytes[p] === 4) {
        const pf = bytes[p + 1];
        disposal = pf >> 2 & 7;
        delay = u16(p + 2) || 10;
        transIndex = pf & 1 ? bytes[p + 4] : -1;
        p += 6;
      } else subBlocks();
      continue;
    }
    if (b !== 44) break;
    if (frames.length >= MAX_FRAMES) {
      if (pixelBudget !== Infinity) throw new Error("This GIF has too many frames to paste");
      break;
    }
    if ((frames.length + 1) * width * height > pixelBudget) throw new Error("This GIF is too large to paste as an animation");
    if (lastRect && lastDisposal === 2) {
      const [x0, y0, w0, h0] = lastRect;
      for (let y2 = y0; y2 < Math.min(height, y0 + h0); y2++) canvas.fill(0, (y2 * width + x0) * 4, (y2 * width + Math.min(width, x0 + w0)) * 4);
    } else if (lastRect && lastDisposal === 3 && restore) canvas.set(restore);
    const x = u16(p), y = u16(p + 2), w = u16(p + 4), h = u16(p + 6), f = bytes[p + 8];
    if (!w || !h || w > MAX_SIDE || h > MAX_SIDE) throw new Error("This GIF frame is too large");
    p += 9;
    let table = global;
    if (f & 128) {
      const n = 3 * (1 << (f & 7) + 1);
      table = bytes.subarray(p, p + n);
      p += n;
    }
    const interlaced = !!(f & 64);
    const minSize = bytes[p++];
    if (minSize < 2 || minSize > 11) throw new Error("this GIF is damaged");
    const idx = lzw(subBlocks(), minSize, w * h);
    restore = disposal === 3 ? canvas.slice() : null;
    if (table) {
      const rows = [];
      if (interlaced) for (const [start, step] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let r = start; r < h; r += step) rows.push(r);
      for (let r = 0; r < h; r++) {
        const row = interlaced ? rows[r] : r;
        const cy = y + row;
        if (cy >= height) continue;
        for (let c = 0; c < w; c++) {
          const cx = x + c;
          if (cx >= width) continue;
          const k = idx[r * w + c];
          if (k === transIndex || k * 3 + 2 >= table.length) continue;
          const o = (cy * width + cx) * 4;
          canvas[o] = table[k * 3];
          canvas[o + 1] = table[k * 3 + 1];
          canvas[o + 2] = table[k * 3 + 2];
          canvas[o + 3] = 255;
        }
      }
    }
    frames.push({ rgba: canvas.slice(), delay });
    lastRect = [x, y, w, h];
    lastDisposal = disposal;
    delay = 10;
    transIndex = -1;
    disposal = 0;
  }
  if (!frames.length) throw new Error("this GIF has no pictures");
  return { width, height, frames };
}
function gifHolds(delays, fps) {
  let t = 0, at = 0;
  return delays.map((d) => {
    t += d / 100;
    const end = Math.max(at + 1, Math.round(t * fps));
    const n = end - at;
    at = end;
    return n;
  });
}

// ../2Dope/beta/src/io/gif.ts
function gifHeader(width, height, palette, loop = "forever") {
  if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 480)) throw new Error("Invalid GIF size.");
  const repeats = loop === "forever" ? 0 : loop === "once" ? -1 : Math.max(1, Math.round(loop) - 1);
  const bytes = new Uint8Array(13 + 768 + (repeats < 0 ? 0 : 19));
  bytes.set(new TextEncoder().encode("GIF89a"));
  bytes.set([width & 255, width >> 8, height & 255, height >> 8, 247, 0, 0], 6);
  for (let i = 0; i < 256; i++) bytes.set(palette ? palette[i] ?? [0, 0, 0] : [Math.round((i >> 5) * 255 / 7), Math.round((i >> 2 & 7) * 255 / 7), (i & 3) * 85], 13 + i * 3);
  if (repeats >= 0) bytes.set([33, 255, 11, ...new TextEncoder().encode("NETSCAPE2.0"), 3, 1, repeats & 255, repeats >> 8, 0], 781);
  return bytes;
}
var GIF_CLEAR = 227;
function gifFrame(rgba, width, height, delay, transparent = false, indices, clear = GIF_CLEAR) {
  if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 480) || rgba.length !== width * height * 4 || !Number.isInteger(delay) || delay < 1 || delay > 65535) throw new Error("Invalid GIF frame.");
  const pixels = width * height;
  const codes = pixels + Math.ceil(pixels / 250) + 1;
  const packed = new Uint8Array(Math.ceil(codes * 9 / 8));
  let bit = 0;
  const write = (code) => {
    const at = bit >> 3, shift = bit & 7;
    packed[at] = packed[at] | code << shift & 255;
    if (at + 1 < packed.length) packed[at + 1] = packed[at + 1] | code >> 8 - shift;
    bit += 9;
  };
  for (let i = 0; i < pixels; i++) {
    if (i % 250 === 0) write(256);
    if (indices) {
      write(indices[i]);
      continue;
    }
    const p = i * 4;
    let index = Math.round(rgba[p] * 7 / 255) << 5 | Math.round(rgba[p + 1] * 7 / 255) << 2 | Math.round(rgba[p + 2] * 3 / 255);
    if (transparent) {
      if (rgba[p + 3] < 128) index = GIF_CLEAR;
      else if (index === GIF_CLEAR) index = GIF_CLEAR - 1;
    }
    write(index);
  }
  write(257);
  const out = new Uint8Array(19 + packed.length + Math.ceil(packed.length / 255) + 1);
  out.set([33, 249, 4, transparent ? 9 : 4, delay & 255, delay >> 8, transparent ? clear : 0, 0, 44, 0, 0, 0, 0, width & 255, width >> 8, height & 255, height >> 8, 0, 8]);
  let offset = 19;
  for (let i = 0; i < packed.length; i += 255) {
    const chunk = packed.subarray(i, i + 255);
    out[offset++] = chunk.length;
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

// ../2Dope/beta/src/core/dither.ts
var hex = (s) => s.split(" ").map((h) => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]);
var levels = (n) => {
  const out = [];
  const v = (i) => Math.round(i * 255 / (n - 1));
  for (let r = 0; r < n; r++) for (let g = 0; g < n; g++) for (let b = 0; b < n; b++) out.push([v(r), v(g), v(b)]);
  return out;
};
var PALETTES = [
  { id: "bw", label: "Black and white (1-bit)", colors: hex("000000 ffffff") },
  { id: "gameboy", label: "Game Boy green", colors: hex("0f380f 306230 8bac0f 9bbc0f") },
  { id: "cga", label: "CGA (4 colours)", colors: hex("000000 55ffff ff55ff ffffff") },
  { id: "ega", label: "EGA (16 colours)", colors: hex("000000 0000aa 00aa00 00aaaa aa0000 aa00aa aa5500 aaaaaa 555555 5555ff 55ff55 55ffff ff5555 ff55ff ffff55 ffffff") },
  { id: "c64", label: "Commodore 64", colors: hex("000000 ffffff 880000 aaffee cc44cc 00cc55 0000aa eeee77 dd8855 664400 ff7777 333333 777777 aaff66 0088ff bbbbbb") },
  { id: "zx", label: "ZX Spectrum", colors: hex("000000 0000d7 d70000 d700d7 00d700 00d7d7 d7d700 d7d7d7 0000ff ff0000 ff00ff 00ff00 00ffff ffff00 ffffff") },
  { id: "pico8", label: "PICO-8", colors: hex("000000 1d2b53 7e2553 008751 ab5236 5f574f c2c3c7 fff1e8 ff004d ffa300 ffec27 00e436 29adff 83769c ff77a8 ffccaa") },
  { id: "rgb2", label: "8 bright colours", colors: levels(2) },
  { id: "rgb4", label: "64 colours", colors: levels(4) }
];
function bayer(n) {
  let m = [[0]];
  for (let s = 1; s < n; s *= 2) {
    const next = [];
    for (let y = 0; y < s * 2; y++) {
      next.push([]);
      for (let x = 0; x < s * 2; x++) {
        const q = m[y % s][x % s] * 4;
        next[y].push(q + (y < s ? x < s ? 0 : 2 : x < s ? 3 : 1));
      }
    }
    m = next;
  }
  return Int32Array.from(m.flat());
}
function ranked(w, h, score) {
  const cells = Array.from({ length: w * h }, (_, i) => ({ i, s: score(i % w, Math.floor(i / w)) }));
  cells.sort((a, b) => a.s - b.s || a.i - b.i);
  const m = new Int32Array(w * h);
  cells.forEach((c, r) => m[c.i] = r);
  return m;
}
var spread = (w, h) => ranked(w, h, (x, y) => (x * 0.7548776662 + y * 0.569840291) % 1);
var ORDERED = {
  woodcut: { w: 32, h: 16, m: ranked(32, 16, (x, y) => Math.abs(Math.sin((y + 1.5 * Math.sin(x * Math.PI / 16)) * Math.PI / 8))) },
  crosshatch: { w: 8, h: 8, m: ranked(8, 8, (x, y) => Math.min((x + y) % 8, ((x - y) % 8 + 8) % 8) + 0.1 * Math.max((x + y) % 8, ((x - y) % 8 + 8) % 8)) },
  bayer2: { w: 2, h: 2, m: bayer(2) },
  bayer4: { w: 4, h: 4, m: bayer(4) },
  bayer8: { w: 8, h: 8, m: bayer(8) },
  bayer3: { w: 3, h: 3, m: Int32Array.from([0, 7, 3, 6, 5, 2, 4, 1, 8]) },
  grid5x3: { w: 5, h: 3, m: spread(5, 3) },
  grid8x1: { w: 8, h: 1, m: Int32Array.from([0, 4, 2, 6, 1, 5, 3, 7]) },
  grid1x8: { w: 1, h: 8, m: Int32Array.from([0, 4, 2, 6, 1, 5, 3, 7]) },
  grid12x4: { w: 12, h: 4, m: spread(12, 4) },
  grid4x12: { w: 4, h: 12, m: spread(4, 12) },
  diagonal5: { w: 5, h: 5, m: ranked(5, 5, (x, y) => (x + y) % 5 * 5 + x) },
  cluster8: { w: 8, h: 8, m: ranked(8, 8, (x, y) => Math.hypot(x - 3.5, y - 3.5)) }
};
function orderedAt(o, x, y) {
  const n = o.w * o.h, mx = (x % o.w + o.w) % o.w, my = (y % o.h + o.h) % o.h;
  return o.m[my * o.w + mx] / n - 0.5 + 0.5 / n;
}

// ../2Dope/beta/src/io/gifpalette.ts
var ColourSample = class {
  px = [];
  add(rgba, step = 1) {
    for (let i = 0; i < rgba.length; i += 4 * step) if (rgba[i + 3] >= 128) this.px.push(rgba[i] << 16 | rgba[i + 1] << 8 | rgba[i + 2]);
  }
};
function medianCut(colours, n) {
  if (!colours.length) return [[0, 0, 0]];
  const ch = (c, k) => c >> 16 - 8 * k & 255;
  let boxes = [colours.slice()];
  while (boxes.length < n) {
    let best = -1, bestRange = 0, bestK = 0;
    boxes.forEach((b2, i) => {
      if (b2.length < 2) return;
      for (let k = 0; k < 3; k++) {
        let lo = 255, hi = 0;
        for (const c of b2) {
          const v = ch(c, k);
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
        if (hi - lo > bestRange) {
          bestRange = hi - lo;
          best = i;
          bestK = k;
        }
      }
    });
    if (best < 0) break;
    const b = boxes[best].sort((x, y) => ch(x, bestK) - ch(y, bestK)), mid = b.length >> 1;
    boxes = [...boxes.slice(0, best), b.slice(0, mid), b.slice(mid), ...boxes.slice(best + 1)];
  }
  return boxes.map((b) => {
    const s = [0, 0, 0];
    for (const c of b) for (let k = 0; k < 3; k++) s[k] = s[k] + ch(c, k);
    return s.map((v) => Math.round(v / b.length));
  });
}
function lut(pal) {
  const out = new Uint8Array(32768);
  for (let i = 0; i < 32768; i++) {
    const r = i >> 10 << 3 | 4, g = (i >> 5 & 31) << 3 | 4, b = (i & 31) << 3 | 4;
    let best = 0, bd = Infinity;
    for (let p = 0; p < pal.length; p++) {
      const c = pal[p], d = 0.3 * (r - c[0]) ** 2 + 0.59 * (g - c[1]) ** 2 + 0.11 * (b - c[2]) ** 2;
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    out[i] = best;
  }
  return out;
}
var clamp = (v) => v < 0 ? 0 : v > 255 ? 255 : v;
function mapToPalette(rgba, w, h, pal, o, clear) {
  const table = lut(pal), out = new Uint8Array(w * h);
  const pick = (r, g, b) => table[clamp(r) >> 3 << 10 | clamp(g) >> 3 << 5 | clamp(b) >> 3];
  const ordered = o.dither === "ordered" ? ORDERED[o.ditherScale === 1 ? "bayer2" : o.ditherScale === 3 ? "bayer8" : "bayer4"] : null;
  const spread2 = 255 / Math.max(1, Math.cbrt(pal.length));
  const err = o.dither === "diffusion" ? new Float32Array(w * h * 3) : null;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, p = i * 4;
      if (clear !== void 0 && rgba[p + 3] < 128) {
        out[i] = clear;
        continue;
      }
      let r = rgba[p], g = rgba[p + 1], b = rgba[p + 2];
      if (ordered) {
        const m = orderedAt(ordered, x, y) * spread2;
        r += m;
        g += m;
        b += m;
      }
      if (err) {
        r += err[i * 3];
        g += err[i * 3 + 1];
        b += err[i * 3 + 2];
      }
      const k = pick(r, g, b);
      out[i] = k;
      if (err) {
        const c = pal[k], er = clamp(r) - c[0], eg = clamp(g) - c[1], eb = clamp(b) - c[2];
        for (const [dx, dy, wt] of [[1, 0, 7], [-1, 1, 3], [0, 1, 5], [1, 1, 1]]) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || nx >= w || ny >= h) continue;
          const j = (ny * w + nx) * 3, f = wt / 16;
          err[j] = err[j] + er * f;
          err[j + 1] = err[j + 1] + eg * f;
          err[j + 2] = err[j + 2] + eb * f;
        }
      }
    }
  }
  return out;
}

// ../2Dope/beta/src/io/psd.ts
var MAX_SIDE2 = 8192;
var BLEND = {
  norm: "normal",
  pass: "normal",
  diss: "normal",
  mul: "multiply",
  "mul ": "multiply",
  idiv: "multiply",
  lbrn: "multiply",
  scrn: "screen",
  div: "screen",
  "div ": "screen",
  over: "overlay",
  sLit: "overlay",
  hLit: "overlay",
  vLit: "overlay",
  dark: "darken",
  dkCl: "darken",
  lite: "lighten",
  lgCl: "lighten",
  lddg: "add",
  lbrn2: "add"
};
var Reader = class {
  constructor(b, v = new DataView(b.buffer, b.byteOffset, b.byteLength)) {
    this.b = b;
    this.v = v;
  }
  b;
  v;
  p = 0;
  u8() {
    return this.b[this.p++];
  }
  u16() {
    const x = this.v.getUint16(this.p);
    this.p += 2;
    return x;
  }
  i16() {
    const x = this.v.getInt16(this.p);
    this.p += 2;
    return x;
  }
  u32() {
    const x = this.v.getUint32(this.p);
    this.p += 4;
    return x;
  }
  i32() {
    const x = this.v.getInt32(this.p);
    this.p += 4;
    return x;
  }
  str(n) {
    const s = String.fromCharCode(...this.b.subarray(this.p, this.p + n));
    this.p += n;
    return s;
  }
  skip(n) {
    this.p += n;
  }
  need(n) {
    if (this.p + n > this.b.length) throw new Error("this PSD is cut short");
  }
};
function unpack(src, out) {
  let i = 0, o = 0;
  while (i < src.length && o < out.length) {
    const n = src[i++];
    if (n < 128) {
      const k = Math.min(n + 1, out.length - o, src.length - i);
      out.set(src.subarray(i, i + k), o);
      i += n + 1;
      o += k;
    } else if (n > 128) {
      const k = Math.min(257 - n, out.length - o);
      out.fill(src[i++], o, o + k);
      o += k;
    }
  }
}
function channel(r, end, w, h, depth, compression, rowCounts) {
  const bpc = depth / 8;
  const rowBytes = w * bpc;
  const raw = new Uint8Array(rowBytes * h);
  if (compression === 0) {
    raw.set(r.b.subarray(r.p, Math.min(end, r.p + raw.length)));
  } else if (compression === 1) {
    const counts = rowCounts ?? Array.from({ length: h }, () => r.u16());
    let at = r.p;
    for (let y = 0; y < h; y++) {
      const n = counts[y];
      unpack(r.b.subarray(at, Math.min(end, at + n)), raw.subarray(y * rowBytes, (y + 1) * rowBytes));
      at += n;
    }
  } else throw new Error("this PSD uses a compression 2Dope cannot read yet (ZIP); save it again without it");
  if (bpc === 1) return raw;
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = raw[i * 2];
  return out;
}
// Keep a bounded decoded layer budget in the TieDown adaptation of the reader.
function readPsd(bytes) {
  const r = new Reader(bytes);
  r.need(26);
  if (r.str(4) !== "8BPS") throw new Error("not a PSD");
  const version = r.u16();
  if (version !== 1) throw new Error("this is a large-document PSB, not a PSD");
  r.skip(6);
  const nChan = r.u16(), height = r.u32(), width = r.u32(), depth = r.u16(), mode = r.u16();
  if (!width || !height || width > MAX_SIDE2 || height > MAX_SIDE2 || width * height > 28e6) throw new Error("This PSD is too big.");
  if (nChan < 1 || nChan > 56) throw new Error("This PSD has invalid channels.");
  if (depth !== 8 && depth !== 16) throw new Error(`this PSD is ${depth}-bit; save it as 8 or 16 bits`);
  if (mode !== 3 && mode !== 1) throw new Error("this PSD is not RGB or greyscale; save it as RGB");
  const grey = mode === 1;
  r.skip(r.u32());
  r.skip(r.u32());
  const lmLen = r.u32();
  const lmEnd = r.p + lmLen;
  const layers = [];
  if (lmLen > 0) {
    const liLen = r.u32();
    const liEnd = r.p + liLen;
    if (liLen > 0) {
      const count = Math.abs(r.i16());
      if (count > 1024) throw new Error("This PSD has too many layers.");
      const recs = [];
      for (let i = 0; i < count; i++) {
        const top = r.i32(), left = r.i32(), bottom = r.i32(), right = r.i32();
        const nc = r.u16();
        const chans = [];
        for (let c = 0; c < nc; c++) chans.push({ id: r.i16(), len: r.u32() });
        r.skip(4);
        const blend = r.str(4);
        const opacity = r.u8(), clipping = r.u8(), flags = r.u8();
        r.skip(1);
        const extra = r.u32();
        const exEnd = r.p + extra;
        r.skip(r.u32());
        r.skip(r.u32());
        const nameLen = r.u8();
        let name = r.str(nameLen);
        r.skip((4 - (nameLen + 1) % 4) % 4);
        let folder = false;
        while (r.p + 12 <= exEnd) {
          const sig = r.str(4);
          if (sig !== "8BIM" && sig !== "8B64") break;
          const key = r.str(4);
          const len = r.u32();
          const at = r.p;
          if (key === "luni" && len >= 4) {
            const n2 = r.u32();
            let s = "";
            for (let k = 0; k < n2 && r.p + 2 <= at + len; k++) s += String.fromCharCode(r.u16());
            if (s) name = s;
          } else if ((key === "lsct" || key === "lsdk") && len >= 4) {
            const type = r.u32();
            if (type === 1 || type === 2 || type === 3) folder = true;
          }
          r.p = at + len + len % 2;
        }
        r.p = exEnd;
        recs.push({ top, left, w: Math.max(0, right - left), h: Math.max(0, bottom - top), chans, blend, opacity: opacity / 255, clip: clipping === 1, hidden: !!(flags & 2), name: name.replace(/\0/g, "").trim(), folder });
      }
      let totalPixels = 0;
      for (const rec of recs) {
        totalPixels += rec.w * rec.h;
        if (rec.w > MAX_SIDE2 || rec.h > MAX_SIDE2 || totalPixels > 28e6) throw new Error("This PSD has too many layer pixels.");
        const planes2 = /* @__PURE__ */ new Map();
        for (const ch of rec.chans) {
          const end = r.p + ch.len;
          if (ch.len >= 2) {
            const comp2 = r.u16();
            if (ch.id >= -1 && rec.w && rec.h) planes2.set(ch.id, channel(r, end, rec.w, rec.h, depth, comp2));
          }
          r.p = end;
        }
        if (rec.folder || !rec.w || !rec.h) continue;
        const n2 = rec.w * rec.h;
        const rgba2 = new Uint8ClampedArray(n2 * 4);
        const R = planes2.get(0), G = grey ? R : planes2.get(1), B = grey ? R : planes2.get(2), A = planes2.get(-1);
        for (let i = 0; i < n2; i++) {
          rgba2[i * 4] = R?.[i] ?? 0;
          rgba2[i * 4 + 1] = G?.[i] ?? 0;
          rgba2[i * 4 + 2] = B?.[i] ?? 0;
          rgba2[i * 4 + 3] = A ? A[i] : 255;
        }
        layers.push({ name: rec.name || `Layer ${layers.length + 1}`, left: rec.left, top: rec.top, width: rec.w, height: rec.h, rgba: rgba2, opacity: rec.opacity, visible: !rec.hidden, blend: BLEND[rec.blend] ?? BLEND[rec.blend.trim()] ?? "normal", clip: rec.clip });
      }
      r.p = liEnd;
    }
    r.p = lmEnd;
  }
  if (layers.length) return { width, height, layers };
  r.need(2);
  const comp = r.u16();
  const counts = comp === 1 ? Array.from({ length: height * nChan }, () => r.u16()) : void 0;
  const planes = [];
  for (let c = 0; c < Math.min(nChan, grey ? 2 : 4); c++) {
    planes.push(channel(r, bytes.length, width, height, depth, comp, counts?.slice(c * height, (c + 1) * height)));
    if (comp === 1) r.p += counts.slice(c * height, (c + 1) * height).reduce((a, b) => a + b, 0);
    else r.p += width * height * (depth / 8);
  }
  const n = width * height;
  const rgba = new Uint8ClampedArray(n * 4);
  const alpha = grey ? planes[1] : planes[3];
  for (let i = 0; i < n; i++) {
    rgba[i * 4] = planes[0][i];
    rgba[i * 4 + 1] = (grey ? planes[0] : planes[1])[i];
    rgba[i * 4 + 2] = (grey ? planes[0] : planes[2])[i];
    rgba[i * 4 + 3] = alpha ? alpha[i] : 255;
  }
  return { width, height, layers: [{ name: "Picture", left: 0, top: 0, width, height, rgba, opacity: 1, visible: true, blend: "normal", clip: false }] };
}
export {
  ColourSample,
  decodeGif,
  gifFrame,
  gifHeader,
  gifHolds,
  mapToPalette,
  medianCut,
  readPsd
};
