// Unminified vector renderer and stroke reader from 2Dope (002ae6d6).
// Entry parses native stroke records, checks their resource budget, then calls drawVectorStroke.

// ../2Dope/beta/src/core/brush.ts
var NO_TILT_SHADE = {
  enabled: false,
  threshold: 40,
  size: 3,
  opacity: 0.45,
  roundness: 0.35,
  hardness: 0.1,
  grain: 0.8
};
var clamp01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
function dyn(control, min = 0, curve = 1, jitter = 0, invert2 = false) {
  return { control, min, curve, jitter, invert: invert2 };
}
function curveAt(points, x) {
  if (!points.length) return x;
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    if (x <= x1) {
      const [x0, y0] = points[i - 1];
      return x1 - x0 > 1e-9 ? y0 + (y1 - y0) * (x - x0) / (x1 - x0) : y1;
    }
  }
  return points[points.length - 1][1];
}
function evalDynamic(d, s, rnd) {
  let v = d.control === "pressure" ? s.pressure : d.control === "tilt" ? s.tilt : d.control === "speed" ? s.speed : 1;
  if (d.control !== "off") {
    if (d.points) {
      v = clamp01(curveAt(d.points, clamp01(v)));
      if (d.invert) v = 1 - v;
    } else {
      if (d.invert) v = 1 - v;
      v = Math.pow(clamp01(v), d.curve);
    }
    v = d.min + (1 - d.min) * v;
  }
  if (d.jitter > 0) v *= 1 - d.jitter * rnd;
  return clamp01(v);
}
var base = {
  name: "Pencil",
  size: 8,
  hardness: 0.8,
  spacing: 0.12,
  opacity: 1,
  flow: 0.9,
  roundness: 1,
  angle: 0,
  followDirection: false,
  sizeDyn: dyn("pressure", 0.25, 1.2),
  opacityDyn: dyn("pressure", 0.35, 1),
  flowDyn: dyn("off"),
  scatter: 0,
  grain: 0.35,
  grainScale: 0.6,
  taperStart: 0,
  taperEnd: 0,
  smoothing: 0.25,
  pulledString: false,
  tiltShade: { ...NO_TILT_SHADE, enabled: true }
};
var PRESETS = [
  base,
  {
    ...base,
    name: "Ink",
    size: 10,
    hardness: 0.98,
    spacing: 0.05,
    flow: 1,
    sizeDyn: dyn("pressure", 0.05, 1.6),
    opacityDyn: dyn("off"),
    grain: 0,
    taperStart: 30,
    taperEnd: 40,
    smoothing: 0.45,
    postSmooth: 0.5,
    tiltShade: NO_TILT_SHADE
  },
  {
    ...base,
    name: "Brush Pen",
    size: 18,
    hardness: 0.98,
    spacing: 0.04,
    flow: 1,
    roundness: 0.75,
    angle: 30,
    sizeDyn: dyn("pressure", 0.02, 2.2),
    opacityDyn: dyn("off"),
    grain: 0,
    taperStart: 50,
    taperEnd: 90,
    smoothing: 0.55,
    postSmooth: 0.6,
    tiltShade: NO_TILT_SHADE
  },
  {
    ...base,
    name: "Fine Liner",
    size: 4,
    hardness: 0.98,
    spacing: 0.05,
    flow: 1,
    sizeDyn: dyn("pressure", 0.75, 1),
    opacityDyn: dyn("off"),
    grain: 0,
    taperStart: 6,
    taperEnd: 6,
    smoothing: 0.4,
    postSmooth: 0.4,
    tiltShade: NO_TILT_SHADE
  },
  {
    ...base,
    name: "Pixel Ink",
    size: 3,
    hardness: 0.98,
    spacing: 0.05,
    flow: 1,
    sizeDyn: dyn("off"),
    opacityDyn: dyn("off"),
    grain: 0,
    smoothing: 0.3,
    postSmooth: 0.3,
    antiAlias: false,
    tiltShade: NO_TILT_SHADE
  },
  {
    ...base,
    name: "Marker",
    size: 28,
    hardness: 0.6,
    spacing: 0.05,
    opacity: 0.7,
    flow: 0.25,
    roundness: 0.35,
    angle: 35,
    sizeDyn: dyn("off"),
    opacityDyn: dyn("off"),
    grain: 0,
    smoothing: 0.2,
    tiltShade: NO_TILT_SHADE
  },
  {
    ...base,
    name: "Charcoal",
    size: 26,
    hardness: 0.35,
    spacing: 0.15,
    opacity: 0.9,
    flow: 0.5,
    roundness: 0.6,
    followDirection: true,
    sizeDyn: dyn("pressure", 0.5, 1),
    opacityDyn: dyn("pressure", 0.1, 1.4),
    flowDyn: dyn("off", 0, 1, 0.4),
    scatter: 0.08,
    grain: 0.75,
    grainScale: 1.2,
    smoothing: 0.1,
    tiltShade: { enabled: true, threshold: 35, size: 2.5, opacity: 0.55, roundness: 0.3, hardness: 0.05, grain: 0.9 }
  },
  {
    ...base,
    name: "Shading Pencil",
    size: 6,
    hardness: 0.7,
    spacing: 0.1,
    flow: 0.8,
    grain: 0.5,
    grainScale: 0.5,
    tiltShade: { enabled: true, threshold: 30, size: 5, opacity: 0.35, roundness: 0.25, hardness: 0.05, grain: 0.85 }
  },
  {
    ...base,
    name: "Textured Paint",
    size: 48,
    hardness: 0.7,
    spacing: 0.12,
    opacity: 1,
    flow: 0.28,
    sizeDyn: dyn("pressure", 0.35, 1),
    opacityDyn: dyn("pressure", 0.2, 1),
    grain: 0.7,
    grainScale: 0.4,
    taperStart: 12,
    taperEnd: 20,
    smoothing: 0.2,
    tiltShade: NO_TILT_SHADE
  },
  {
    ...base,
    name: "Soft Airbrush",
    size: 90,
    hardness: 0,
    spacing: 0.1,
    opacity: 0.6,
    flow: 0.08,
    sizeDyn: dyn("off"),
    opacityDyn: dyn("off"),
    flowDyn: dyn("pressure", 0, 1.5),
    grain: 0,
    smoothing: 0.3,
    tiltShade: NO_TILT_SHADE
  },
  { ...base, name: "Watercolor", size: 48, hardness: 0.2, spacing: 0.12, opacity: 0.75, flow: 0.22, grain: 0.25, smoothing: 0.15, wetLive: true, wetPull: 0.7, wetWater: 0.5, wetLoad: 0.7, tiltShade: NO_TILT_SHADE }
];
for (const [name, mode, tip, size, spacing, aspect] of [
  ["Vector Ink", "ink", "dot", 12, 0.12, 1],
  ["Vector Chisel", "flat", "dot", 24, 0.12, 0.2],
  ["Vector Dry Ink", "stamp", "dry", 20, 0.12, 1],
  ["Vector Pencil", "stamp", "pencil", 12, 0.1, 0.65],
  ["Vector Dots", "stamp", "dot", 14, 1.6, 1],
  ["Vector Pattern", "stamp", "dash", 22, 1.2, 1]
]) PRESETS.push({ ...structuredClone(base), name, size, spacing, roundness: aspect, angle: mode === "flat" ? -35 : 0, followDirection: tip === "dash", sizeDyn: dyn("pressure", 0.15, 1), opacity: 1, flow: tip === "pencil" ? 0.6 : 1, vectorStyle: { v: 1, mode, tip } });
var unit = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
function readCurvePoints(v) {
  if (!Array.isArray(v) || v.length < 2 || v.length > 16) return null;
  const out = [];
  for (const p of v) {
    if (!Array.isArray(p) || p.length !== 2 || !unit(p[0]) || !unit(p[1])) return null;
    if (out.length && p[0] < out[out.length - 1][0]) return null;
    out.push([p[0], p[1]]);
  }
  return out;
}
function sanitizeBrushExtras(b) {
  if (b.wetLive !== void 0 && typeof b.wetLive !== "boolean") delete b.wetLive;
  for (const key of ["wetWater", "wetLoad"]) {
    const v = b[key];
    if (v !== void 0) {
      if (typeof v !== "number" || !Number.isFinite(v)) delete b[key];
      else b[key] = clamp01(v);
    }
  }
  for (const k of ["sizeDyn", "opacityDyn", "flowDyn"]) {
    const d = b[k];
    if (d && d.points !== void 0) {
      const pts = readCurvePoints(d.points);
      if (pts) d.points = pts;
      else delete d.points;
    }
  }
  for (const k of ["taperSize", "taperOpacity", "taperShape", "grainMin", "grainMovement", "grainFollow"]) {
    const v = b[k];
    if (v === void 0) continue;
    if (typeof v !== "number" || !Number.isFinite(v)) delete b[k];
    else b[k] = clamp01(v);
  }
  if (b.grainRotation !== void 0 && !(typeof b.grainRotation === "number" && Number.isFinite(b.grainRotation))) delete b.grainRotation;
  if (b.grainRef !== void 0 && !(typeof b.grainRef === "number" && Number.isFinite(b.grainRef) && b.grainRef > 0)) delete b.grainRef;
  if (b.grainMode !== void 0 && b.grainMode !== "height") delete b.grainMode;
  if (b.grainBoil !== void 0 && b.grainBoil !== 1 && b.grainBoil !== 2 && b.grainBoil !== 3) delete b.grainBoil;
  if (b.dual !== void 0) {
    const d = b.dual, num2 = (v) => typeof v === "number" && Number.isFinite(v);
    if (!d || typeof d !== "object" || d.mode !== "add" && d.mode !== "mask" || !num2(d.size) || !num2(d.spacing) || !num2(d.hardness)) delete b.dual;
    else b.dual = {
      mode: d.mode,
      hardness: clamp01(d.hardness),
      size: Math.max(0.05, Math.min(4, d.size)),
      spacing: Math.max(0.02, Math.min(4, d.spacing)),
      scatter: num2(d.scatter) ? Math.max(0, Math.min(8, d.scatter)) : 0,
      roundness: num2(d.roundness) ? Math.max(0.05, Math.min(1, d.roundness)) : 1,
      ...typeof d.tipImage === "string" && d.tipImage ? { tipImage: d.tipImage } : {},
      ...num2(d.sizeJitter) ? { sizeJitter: clamp01(d.sizeJitter) } : {},
      ...d.follow === true ? { follow: true } : {},
      ...num2(d.opacity) ? { opacity: clamp01(d.opacity) } : {}
    };
  }
  if (b.tiltDyn !== void 0) {
    const t = b.tiltDyn, num2 = (v) => typeof v === "number" && Number.isFinite(v);
    if (!t || typeof t !== "object" || !num2(t.size) || !num2(t.opacity) || !num2(t.start)) delete b.tiltDyn;
    else b.tiltDyn = { size: Math.max(-1, Math.min(1, t.size)), opacity: clamp01(t.opacity), start: Math.max(0, Math.min(80, t.start)), ...t.azimuth === true ? { azimuth: true } : {} };
  }
  return b;
}

// ../2Dope/beta/src/core/rng.ts
function hash01(seed, index, salt = 0) {
  let h = (seed ^ Math.imul(index + 2654435769, 2246822507) ^ Math.imul(salt + 1, 3266489909)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 2146121005);
  h ^= h >>> 15;
  h = Math.imul(h, 2221713035);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// ../2Dope/beta/src/core/stroke.ts
function tiltAmount(p) {
  return Math.min(1, Math.hypot(p.tiltX, p.tiltY) / 90);
}
function strokeLength(points) {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    len += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return len;
}

// ../2Dope/beta/src/core/selxform.ts
function applyPoint(m, x, y) {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}
function invert(m) {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return null;
  const a = m[3] / det;
  const b = -m[1] / det;
  const c = -m[2] / det;
  const d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

// ../2Dope/beta/src/core/vectorstyle.ts
var UNIT = [1, 0, 0, 1, 0, 0];
var MAX_STAMPS = 12e3;
var MAX_STYLE_POINTS = 2e4;
var VECTOR_RESOURCE_BUDGET = 64 * 1024 * 1024;
function vectorResourceCost(rec) {
  return (rec.shape?.path.length ?? 0) * 2 + (rec.style?.mask?.alpha.length ?? 0) + (rec.clips?.reduce((n, c) => n + c.runs.length * 8, 0) ?? 0) + (rec.controls?.anchors.length ?? 0) * 96;
}
function assertVectorBudget(strokes) {
  let cost = 0;
  for (const rec of strokes) {
    cost += vectorResourceCost(rec);
    if (cost > VECTOR_RESOURCE_BUDGET) throw new Error("The project has reached its editable vector material/clip limit (64 MB).");
  }
}
function readVectorStyle(value) {
  const s = value;
  if (!s || s.v !== 1 || !["ink", "flat", "stamp"].includes(s.mode) || !["dry", "pencil", "dot", "dash", "custom"].includes(s.tip)) throw new Error("Unsupported vector brush renderer or tip");
  if (s.step !== void 0 && (!Number.isFinite(s.step) || s.step < 0.05 || s.step > 1e7)) throw new Error("Invalid vector spacing");
  if (s.matrix) readMatrix(s.matrix);
  if (s.mask) {
    const m = s.mask;
    if (!Number.isInteger(m.width) || !Number.isInteger(m.height) || m.width < 1 || m.height < 1 || m.width > 128 || m.height > 128 || typeof m.alpha !== "string" || m.alpha.length !== m.width * m.height * 2 || !/^[0-9a-f]+$/i.test(m.alpha)) throw new Error("Invalid vector tip: maximum 128 \xD7 128 alpha pixels");
    if (!/[1-9a-f]/i.test(m.alpha)) throw new Error("The vector tip has no visible pixels");
  }
  if (s.mode === "stamp" && s.tip === "custom" && !s.mask) throw new Error("The custom vector tip is missing");
  return structuredClone(s);
}
function readMatrix(v) {
  if (!Array.isArray(v) || v.length !== 6 || !v.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 1e7) || !invert(v)) throw new Error("Invalid vector transform");
  return v;
}
function readVectorClips(v) {
  if (!Array.isArray(v) || v.length > 16) throw new Error("Too many vector selection clips");
  return v.map((c) => {
    if (!c || !Array.isArray(c.runs) || c.runs.length > 196608 || c.runs.length % 3 || !c.runs.every((n) => Number.isInteger(n) && Math.abs(n) <= 1e6)) throw new Error("Invalid vector selection clip");
    for (let i = 0; i < c.runs.length; i += 3) {
      if (c.runs[i + 2] <= c.runs[i + 1] || i && (c.runs[i] < c.runs[i - 3] || c.runs[i] === c.runs[i - 3] && c.runs[i + 1] < c.runs[i - 1])) throw new Error("Invalid vector selection span");
    }
    return { runs: [...c.runs], matrix: readMatrix(c.matrix) };
  });
}
function readVectorControls(v, count) {
  const c = v;
  const index = (k) => /^\d+$/.test(k) && Number(k) < count;
  if (!c || !Array.isArray(c.anchors) || c.anchors.length > count || !c.anchors.every((n, i) => Number.isInteger(n) && n >= 0 && n < count && (!i || n > c.anchors[i - 1])) || !c.modes || !c.handles || Object.keys(c.modes).length > count || Object.keys(c.handles).length > count) throw new Error("Invalid authored vector controls");
  if (!Object.entries(c.modes).every(([k, m]) => index(k) && ["curve", "straight"].includes(m))) throw new Error("Invalid vector corner mode");
  if (!Object.entries(c.handles).every(([k, h]) => index(k) && h && ["inx", "iny", "outx", "outy"].every((n) => Number.isFinite(h[n]) && Math.abs(h[n]) <= 1e6))) throw new Error("Invalid vector handle");
  return structuredClone(c);
}
function prepareVectorStroke(rec) {
  const source = rec.style ?? rec.brush.vectorStyle;
  if (!source) return rec;
  if (rec.points.length > MAX_STYLE_POINTS) throw new Error("This editable vector line exceeds 20,000 samples. Finish long artwork as several strokes.");
  if (rec.style && rec.points.every((p) => p.u !== void 0 && p.speed !== void 0)) return rec;
  const style = readVectorStyle(source);
  let u = 0;
  const points = rec.points.map((p, i) => {
    const prev = rec.points[Math.max(0, i - 1)];
    const d = Math.hypot(p.x - prev.x, p.y - prev.y);
    u += d;
    return { ...p, u: p.u ?? u, speed: p.speed ?? Math.min(1, d / Math.max(1, p.t - prev.t) / 2) };
  });
  const length = points.at(-1)?.u ?? 0;
  style.step ??= Math.max(0.05, rec.brush.size * Math.max(0.02, rec.brush.spacing), length / (MAX_STAMPS - 1));
  const { vectorStyle: _, tipImage: _tip, grainImage: _grain, ...brush2 } = rec.brush;
  return { ...rec, style, brush: brush2, points };
}
function canonicalPoints(rec) {
  const inv = rec.style?.matrix && invert(rec.style.matrix);
  return inv ? rec.points.map((p) => {
    const [x, y] = applyPoint(inv, p.x, p.y);
    return { ...p, x, y };
  }) : rec.points;
}
function styledRadius(rec, p, index) {
  const b = rec.brush;
  const signal = { pressure: p.pressure, tilt: Math.min(1, Math.hypot(p.tiltX, p.tiltY) / 90), speed: p.speed ?? 0 };
  let taper = 1;
  const start = rec.points[0]?.u ?? 0, end = rec.points.at(-1)?.u ?? start, u = p.u ?? start;
  if (b.taperStart > 0) taper = Math.min(taper, Math.sqrt(Math.max(0, (u - start) / b.taperStart)));
  if (b.taperEnd > 0) taper = Math.min(taper, Math.sqrt(Math.max(0, (end - u) / b.taperEnd)));
  return Math.max(0.05, b.size / 2 * evalDynamic(b.sizeDyn, signal, hash01(rec.seed, index, 1)) * (p.w ?? 1) * Math.max(0.05, taper));
}
function vectorDabs(input) {
  const rec = prepareVectorStroke(input), pts = canonicalPoints(rec), style = rec.style;
  if (!pts.length) return [];
  const step = style.step, out = [];
  const first = pts[0].u, last = pts.at(-1).u;
  let segment = 1;
  const begin = Math.ceil((first - 1e-8) / step), end = Math.floor((last + 1e-8) / step);
  for (let k = begin; k <= end && out.length < MAX_STAMPS; k++) {
    const u = k * step;
    while (segment < pts.length - 1 && pts[segment].u < u) segment++;
    const a = pts[Math.max(0, segment - 1)], b = pts[Math.min(segment, pts.length - 1)];
    const t = b.u === a.u ? 0 : Math.max(0, Math.min(1, (u - a.u) / (b.u - a.u)));
    const p = { ...a, u, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, pressure: a.pressure + (b.pressure - a.pressure) * t, w: (a.w ?? 1) + ((b.w ?? 1) - (a.w ?? 1)) * t, tiltX: a.tiltX + (b.tiltX - a.tiltX) * t, tiltY: a.tiltY + (b.tiltY - a.tiltY) * t, speed: (a.speed ?? 0) + ((b.speed ?? 0) - (a.speed ?? 0)) * t };
    const signal = { pressure: p.pressure, tilt: Math.min(1, Math.hypot(p.tiltX, p.tiltY) / 90), speed: p.speed };
    const scatter = rec.brush.scatter * rec.brush.size;
    out.push({ x: p.x + (hash01(rec.seed, k, 8) - 0.5) * scatter, y: p.y + (hash01(rec.seed, k, 9) - 0.5) * scatter, radius: styledRadius(rec, p, k), angle: rec.brush.angle * Math.PI / 180 + (rec.brush.followDirection ? Math.atan2(b.y - a.y, b.x - a.x) : 0), alpha: rec.brush.flow * evalDynamic(rec.brush.flowDyn, signal, hash01(rec.seed, k, 3)) * evalDynamic(rec.brush.opacityDyn, signal, hash01(rec.seed, k, 4)), index: k });
  }
  return out;
}
function vectorReach(rec) {
  let width = 1;
  for (const p of rec.points) width = Math.max(width, p.w ?? 1);
  const m = rec.style?.matrix ?? UNIT;
  return rec.brush.size * (0.75 * width + (rec.style?.mode === "stamp" ? rec.brush.scatter : 0)) * Math.max(Math.hypot(m[0], m[1]) + Math.hypot(m[2], m[3]), 1);
}

// ../2Dope/beta/src/core/vectorcut.ts
function vectorWidths(rec, totalLength) {
  const b = rec.brush;
  const out = [];
  let dist = 0;
  for (let i = 0; i < rec.points.length; i++) {
    const p = rec.points[i];
    if (i > 0) {
      const q = rec.points[i - 1];
      dist += Math.hypot(p.x - q.x, p.y - q.y);
    }
    const s = { pressure: p.pressure, tilt: tiltAmount(p), speed: 0 };
    let w = b.size / 2 * evalDynamic(b.sizeDyn, s, hash01(rec.seed, i, 1)) * (p.w ?? 1);
    let f = 1;
    if (b.taperStart > 0) f = Math.min(f, Math.sqrt(Math.min(1, dist / b.taperStart)));
    if (b.taperEnd > 0 && Number.isFinite(totalLength)) {
      f = Math.min(f, Math.sqrt(Math.max(0, Math.min(1, (totalLength - dist) / b.taperEnd))));
    }
    w *= Math.max(0.05, f);
    out.push(Math.max(0.3, w));
  }
  return out;
}

// ../2Dope/beta/src/brush/vectorstyled.ts
var coverage;
var tips = /* @__PURE__ */ new Map();
var marks = /* @__PURE__ */ new Map();
var markPixels = 0;
var CACHE_PIXELS = 2 * 1024 * 1024;
function compositeMark(ctx, rec, c, x, y, resolution) {
  ctx.save();
  applyVectorClips(ctx, rec);
  ctx.globalAlpha *= rec.brush.opacity;
  ctx.drawImage(c, x, y, c.width / resolution, c.height / resolution);
  ctx.restore();
}
function tipFor(s) {
  const key = s.tip === "custom" ? JSON.stringify(s.mask) : s.tip;
  const hit = tips.get(key);
  if (hit) {
    tips.delete(key);
    tips.set(key, hit);
    return hit;
  }
  const c = document.createElement("canvas");
  c.width = s.tip === "custom" ? s.mask.width : 64;
  c.height = s.tip === "custom" ? s.mask.height : 64;
  const g = c.getContext("2d"), image = g.createImageData(c.width, c.height);
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    const i = y * c.width + x, nx = (x + 0.5) / c.width * 2 - 1, ny = (y + 0.5) / c.height * 2 - 1;
    let a = 0;
    if (s.tip === "custom") a = parseInt(s.mask.alpha.slice(i * 2, i * 2 + 2), 16);
    else if (s.tip === "dash") a = Math.abs(nx) < 0.85 && Math.abs(ny) < 0.24 ? 255 : 0;
    else if (nx * nx + ny * ny < 1) {
      const noise = hash01(937, i, 7);
      a = s.tip === "dry" ? noise > 0.55 && Math.sin(x * 0.8 + y * 0.13) > -0.7 ? 255 : 0 : s.tip === "pencil" ? noise > 0.48 ? Math.round(50 + noise * 170) : 0 : 255;
    }
    image.data[i * 4 + 3] = a;
  }
  g.putImageData(image, 0, 0);
  tips.set(key, c);
  while (tips.size > 16) tips.delete(tips.keys().next().value);
  return c;
}
function hull(points) {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const lo = [], hi = [];
  for (const p of points) {
    while (lo.length > 1 && cross(lo.at(-2), lo.at(-1), p) <= 0) lo.pop();
    lo.push(p);
  }
  for (const p of [...points].reverse()) {
    while (hi.length > 1 && cross(hi.at(-2), hi.at(-1), p) <= 0) hi.pop();
    hi.push(p);
  }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)];
}
function polygon(g, p) {
  if (!p.length) return;
  g.moveTo(...p[0]);
  for (const q of p.slice(1)) g.lineTo(...q);
  g.closePath();
}
function drawStyledVector(ctx, rec) {
  if (!rec.points.length) return;
  const s = rec.style, pts = canonicalPoints(rec), m = s.matrix ?? UNIT;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of rec.points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  const margin = vectorReach(rec) + 2;
  x0 = Math.floor(x0 - margin);
  y0 = Math.floor(y0 - margin);
  x1 = Math.ceil(x1 + margin);
  y1 = Math.ceil(y1 + margin);
  const width = x1 - x0, height = y1 - y0;
  const tr = ctx.getTransform();
  const resolution = Math.min(4, Math.max(1, Math.hypot(tr.a, tr.b), Math.hypot(tr.c, tr.d)), 2048 / width, 2048 / height, Math.sqrt(1048576 / (width * height)));
  const cached = marks.get(rec);
  if (cached && cached.resolution === resolution && cached.points === rec.points && cached.brush === rec.brush && cached.style === rec.style && cached.color === rec.color) {
    marks.delete(rec);
    marks.set(rec, cached);
    compositeMark(ctx, rec, cached.canvas, cached.x, cached.y, resolution);
    return;
  }
  if (cached) {
    markPixels -= cached.canvas.width * cached.canvas.height;
    marks.delete(rec);
    cached.canvas.width = cached.canvas.height = 0;
  }
  coverage ??= document.createElement("canvas");
  const c = coverage;
  c.width = Math.max(1, Math.ceil(width * resolution));
  c.height = Math.max(1, Math.ceil(height * resolution));
  const g = c.getContext("2d");
  g.setTransform(resolution, 0, 0, resolution, -x0 * resolution, -y0 * resolution);
  g.transform(...m);
  g.fillStyle = "#000";
  if (s.mode === "stamp") {
    const tip = tipFor(s);
    for (const dab of vectorDabs(rec)) {
      g.save();
      g.translate(dab.x, dab.y);
      g.rotate(dab.angle);
      g.globalAlpha = Math.max(0, Math.min(1, dab.alpha));
      g.drawImage(tip, -dab.radius, -dab.radius * rec.brush.roundness, dab.radius * 2, dab.radius * 2 * rec.brush.roundness);
      g.restore();
    }
  } else {
    g.beginPath();
    let prev = null;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const r = styledRadius(rec, p, Math.round((p.u ?? i) * 16));
      const angle = s.mode === "flat" ? rec.brush.angle * Math.PI / 180 + (rec.brush.followDirection ? Math.atan2(b.y - a.y, b.x - a.x) : 0) : 0;
      const nib = [];
      const n = s.mode === "flat" ? 4 : 20;
      for (let j = 0; j < n; j++) {
        const t = 2 * Math.PI * (j + (s.mode === "flat" ? 0.125 : 0)) / n;
        const x = Math.cos(t) * r, y = Math.sin(t) * r * (s.mode === "flat" ? rec.brush.roundness : 1);
        nib.push([p.x + x * Math.cos(angle) - y * Math.sin(angle), p.y + x * Math.sin(angle) + y * Math.cos(angle)]);
      }
      polygon(g, nib);
      if (prev) polygon(g, hull([...prev, ...nib]));
      prev = nib;
    }
    g.fill();
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = rec.color;
  g.fillRect(0, 0, c.width, c.height);
  compositeMark(ctx, rec, c, x0, y0, resolution);
  if (rec.controls) {
    const saved = document.createElement("canvas");
    saved.width = c.width;
    saved.height = c.height;
    saved.getContext("2d").drawImage(c, 0, 0);
    marks.set(rec, { canvas: saved, resolution, x: x0, y: y0, points: rec.points, brush: rec.brush, style: rec.style, color: rec.color });
    markPixels += saved.width * saved.height;
    while (markPixels > CACHE_PIXELS || marks.size > 16) {
      const key = marks.keys().next().value, entry = marks.get(key);
      markPixels -= entry.canvas.width * entry.canvas.height;
      entry.canvas.width = entry.canvas.height = 0;
      marks.delete(key);
    }
  }
}
function applyVectorClips(ctx, rec) {
  for (const clip of rec.clips ?? []) {
    const source = new Path2D();
    for (let i = 0; i < clip.runs.length; i += 3) source.rect(clip.runs[i + 1], clip.runs[i], clip.runs[i + 2] - clip.runs[i + 1], 1);
    const path = new Path2D();
    path.addPath(source, new DOMMatrix([...clip.matrix]));
    ctx.clip(path);
  }
}

// ../2Dope/beta/src/brush/vector.ts
function thin(points, minDist) {
  if (points.length < 3) return points;
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const last = out[out.length - 1];
    if (Math.hypot(p.x - last.x, p.y - last.y) >= minDist) out.push(p);
  }
  out.push(points[points.length - 1]);
  return out;
}
var shapePaths = /* @__PURE__ */ new WeakMap();
function drawVectorStroke(ctx, rec, totalLength = Infinity) {
  if (rec.shape) {
    const s = rec.shape;
    ctx.save();
    if (rec.clips?.length) applyVectorClips(ctx, rec);
    ctx.transform(...s.matrix);
    ctx.globalAlpha *= rec.brush.opacity;
    let path = shapePaths.get(s);
    if (!path) {
      path = new Path2D(s.path);
      shapePaths.set(s, path);
    }
    if (s.fill) {
      ctx.fillStyle = s.fill;
      ctx.fill(path, s.rule);
    }
    if (s.stroke && s.width > 0) {
      ctx.strokeStyle = s.stroke;
      ctx.lineWidth = s.width;
      ctx.lineCap = s.cap;
      ctx.lineJoin = s.join;
      ctx.miterLimit = s.miter;
      ctx.stroke(path);
    }
    ctx.restore();
    return;
  }
  if (rec.style || rec.brush.vectorStyle) {
    drawStyledVector(ctx, prepareVectorStroke(rec));
    return;
  }
  if (rec.clips?.length) {
    ctx.save();
    applyVectorClips(ctx, rec);
    drawLegacyVectorStroke(ctx, rec, totalLength);
    ctx.restore();
  } else drawLegacyVectorStroke(ctx, rec, totalLength);
}
function drawLegacyVectorStroke(ctx, rec, totalLength = Infinity) {
  const pts = thin(rec.points, 1.5);
  if (pts.length === 0) return;
  const widths = vectorWidths({ ...rec, points: pts }, totalLength);
  ctx.save();
  ctx.globalAlpha = rec.brush.opacity;
  ctx.fillStyle = rec.color;
  ctx.beginPath();
  if (pts.length === 1) {
    const p = pts[0];
    ctx.arc(p.x, p.y, widths[0], 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }
  const n = pts.length;
  const L = [];
  const R = [];
  const ang = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n - 1, i + 1)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const p = pts[i];
    const w = widths[i];
    L.push([p.x + nx * w, p.y + ny * w]);
    R.push([p.x - nx * w, p.y - ny * w]);
    ang.push(Math.atan2(ny, nx));
  }
  const side = (S, reverse) => {
    const s = reverse ? [...S].reverse() : S;
    for (let i = 1; i < s.length - 1; i++) {
      const c = s[i];
      const nx = s[i + 1];
      ctx.quadraticCurveTo(c[0], c[1], (c[0] + nx[0]) / 2, (c[1] + nx[1]) / 2);
    }
    const last = s[s.length - 1];
    ctx.lineTo(last[0], last[1]);
  };
  ctx.moveTo(L[0][0], L[0][1]);
  side(L, false);
  const pe = pts[n - 1];
  const ae = ang[n - 1];
  ctx.arc(pe.x, pe.y, widths[n - 1], ae, ae + Math.PI, true);
  side(R, true);
  const p0 = pts[0];
  const a0 = ang[0];
  ctx.arc(p0.x, p0.y, widths[0], a0 + Math.PI, a0, true);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// ../2Dope/beta/src/core/video.ts
var VIDEO_MAX_BYTES = 500 * 1024 * 1024;

// ../2Dope/beta/src/core/concepts.ts
var CONCEPT_IDS = ["bouncing-ball", "learn-hit-the-beat", "learn-key-poses", "learn-slow-in-out", "learn-arcs", "learn-anticipation", "learn-walk-cycle", "learn-staging"];
var POSE_TEST = "Pose test: in Range, set Show while playing to Keys only, then play";
var CONCEPT_ASSIGNMENTS = {
  "bouncing-ball": {
    id: "sample-bouncing-ball",
    title: "Bouncing ball",
    brief: "See it: the ball moves farther between drawings as it falls. It squashes on impact and rises to a lower height with each bounce.\nTry it: animate a drop and two smaller bounces in about 12 drawings on twos (two frames per drawing at 24 fps). Start with the top and contact poses. Add in-betweens that bunch up near each high point. Stretch the ball on the fastest part of the fall.\nCheck it: turn on onion skin to compare spacing. Play the bounce and watch that each squash touches the floor.",
    firstAction: "Draw the first high point, the first floor contact and the top of the rebound.",
    items: ["Draw the high points and floor contacts", "Each rebound reaches a lower height", "Space drawings closer together near the high points", "Squash on contact and stretch during fast movement", "Hand in an MP4, a GIF and the editable project"],
    outputs: ["video", "gif", "project"]
  },
  "learn-hit-the-beat": {
    id: "concept-hit-the-beat",
    title: "Hit the beat",
    brief: "See it: animation reads when its big moments land on the sound. A hit is a frame where the picture changes on a beat, a clap or a word.\nTry it: add a sound with Audio \xB7 Import sound. Play it and tap Hit on the Marker button each time you hear a hit, or add a beat grid from the BPM in Marker. Then animate a simple shape so something happens on at least 3 hits: a bounce, a squash, a flash.\nCheck it: play with the sound on. Keep the shapes simple: this exercise is about timing, not detail.",
    firstAction: "Import a short sound and mark three clear beats, claps or words.",
    items: ["Mark three audible hits", "Place a visible change on each marked frame", "Add a small wind-up before one hit and a settle after one hit", "Play with sound and adjust any early or late hits", "Hand in an MP4 with sound and the editable project"],
    outputs: ["video", "project"]
  },
  "learn-key-poses": {
    id: "concept-key-poses",
    title: "Key poses first",
    brief: "See it: key poses show the main beats of an action. A breakdown shows how the body moves between two keys.\nTry it: use three or four keys to show a jump, throw or sit. Mark them Key. Test the action, add a Breakdown between each pair of keys, then add the in-betweens.\nCheck it: in Range, set Show while playing to Keys only. Can you tell what the character does from the keys alone? Switch back to Every drawing to check the finished motion.",
    firstAction: "Draw the starting pose and mark it Key.",
    items: ["Draw 3 or 4 key poses, each marked Key", "Pose test with Keys only: the action reads from the keys alone", "Add a breakdown between each pair of keys", "Fill in the in-betweens", "Every pose has a clear silhouette", "Hand in an MP4 and the editable project"],
    outputs: ["video", "project"]
  },
  "learn-slow-in-out": {
    id: "concept-slow-in-out",
    title: "Slow in and slow out",
    brief: "See it: with equal exposure lengths, small gaps between drawings look slow and large gaps look fast. The guide shows both on one path.\nTry it: draw a ball at each key, then give each dot its own drawing. Keep the ball the same size and hold each of the nine drawings for two frames at 24 fps.\nCheck it: onion skin shows the tight gaps near the keys. Hide the guide and play. The ball should leave slowly, speed through the middle and slow down on arrival.",
    firstAction: "Draw the ball on Key 1 at the left end of the chart.",
    items: ["Draw both keys on the squares", "Centre the seven in-betweens on the dots", "Hold each drawing for two frames", "Hide the guide and play the ease out and ease in", "Hand in an MP4, a GIF and the editable project"],
    outputs: ["video", "gif", "project"]
  },
  "learn-arcs": {
    id: "concept-arcs",
    title: "Follow the arc",
    brief: "See it: a pendulum swings around a fixed pivot. Its weight follows a circular path and slows as it approaches each end.\nTry it: draw the Left key, the Bottom breakdown and the Right key. Keep the rod the same length and place the centre of the weight on each guide mark. Add the return swing. Use the end poses once per loop.\nCheck it: onion skin should show a smooth curve, with tight spacing near the ends and wider spacing through the bottom. Play the loop to check both turns.",
    firstAction: "Connect the Pivot to the Left key and draw the weight centred on the square.",
    items: ["Draw both end keys and the bottom breakdown", "Keep the pivot fixed and the rod the same length", "Centre each weight on the arc. The marks bunch up at both ends", "Play the loop and check for a hitch at either turn", "Hand in an MP4, a GIF and the editable project"],
    outputs: ["video", "gif", "project"]
  },
  "learn-anticipation": {
    id: "concept-anticipation",
    title: "Anticipation and follow-through",
    brief: "See it: before a big action comes a small move the other way (anticipation). After it, loose parts keep going and then settle (follow-through). Together they tell the audience what is about to happen and give the action weight.\nTry it: animate a simple jump, throw or kick. Use the timing strip to plan four beats: rest, wind-up, action and settle. Make the action quick. Let one loose part, such as a tail or sleeve, keep moving briefly after the body lands.\nCheck it: watch for a clear wind-up, a quick action and a settle that takes longer than the action.",
    firstAction: "Draw the resting pose, then the wind-up before the action.",
    items: ["A wind-up in the opposite direction before the action", "The action is fast: only a few drawings", "Something overshoots and settles afterwards", "Hair, a tail or cloth drags behind and catches up", `${POSE_TEST}: rest, wind-up, action and settle read`, "Hand in an MP4 and the editable project"],
    outputs: ["video", "project"]
  },
  "learn-walk-cycle": {
    id: "concept-walk-cycle",
    title: "Walk cycle",
    brief: "See it: on Contact the front heel meets the ground. The body sinks on Down, the free leg passes on Passing, and the body rises to its highest point on Up.\nTry it: read the reference from left to right, then draw one pose per cel in one place on the page. Draw both Contacts first, then the Passing poses, then Down and Up. Swap the legs for the second step. At 24 fps, use about 12 frames per step.\nCheck it: loop both steps. The planted foot should hold its place relative to the ground in a travelling walk. In a walk in place, it should sweep backward evenly.",
    firstAction: "Use the left Contact example to draw your first pose near the centre of the page.",
    items: ["Draw both Contact poses and mark them Key", "Add the Passing positions and mark them Breakdown", "Add Down and Up: the hips rise and fall", "The feet plant without sliding", "The arms swing opposite the legs", "The cycle loops with no jump", "Hand in an MP4, a GIF and the editable project"],
    outputs: ["video", "gif", "project"]
  },
  "learn-staging": {
    id: "concept-staging",
    title: "Stage the shot",
    brief: "See it: staging is presenting an idea so it reads at a glance. A clear focal point, a readable silhouette and depth (foreground, middle ground and background) lead the eye.\nTry it: thumbnail three layouts for the same moment. Draw one at full size. Try placing the focal point near a marked crossing. Overlap foreground, middle ground and background shapes to show depth.\nCheck it: squint, or fill the main character solid black. Can you still tell what is happening?",
    firstAction: "Thumbnail three small layout ideas for the same moment.",
    items: ["Make three thumbnail layouts for one moment", "Choose one layout with a clear focal point", "Overlap foreground, middle ground and background shapes", "Check that the main action reads in silhouette", "Hand in a PNG and the editable project"],
    outputs: ["poster", "project"]
  }
};

// ../2Dope/beta/src/core/assignment.ts
var HAND_IN_DEFAULT_NAME = "{student}-{title}";
var make = (id, title, brief, firstAction, items, outputs) => ({ version: 1, id, title, brief, firstAction, checklist: items.map((t, i) => ({ id: `step-${i + 1}`, text: t, done: false })), started: false, handIn: { outputs, name: HAND_IN_DEFAULT_NAME } });
var SAMPLES = {
  "character-model-sheet": () => make(
    "sample-model-sheet",
    "Character model sheet",
    "Design one character and present it so another artist could draw them on model. Use the sheet areas for a main pose, expressions, details and colour. Keep proportions consistent between views.",
    "Sketch the main pose large in the left area.",
    ["Rough the main pose", "Draw three expressions", "Add two close-up details", "Pick a palette of five to eight colours", "Write short character notes", "Hand in a PNG and the editable project"],
    ["poster", "project"]
  ),
  ...Object.fromEntries(CONCEPT_IDS.map((c) => [c, () => {
    const t = CONCEPT_ASSIGNMENTS[c];
    return make(t.id, t.title, t.brief, t.firstAction, t.items, t.outputs);
  }])),
  "six-panel-board": () => make(
    "sample-six-panel",
    "Six-panel story",
    "Tell a short moment in six storyboard panels: set up the place, introduce the character, build to a problem and land a clear ending. Write one line of action or dialogue for each panel.",
    "Sketch panel 1: where are we?",
    ["Panel 1: establish the place", "Panels 2\u20133: introduce the character and goal", "Panels 4\u20135: the problem builds", "Panel 6: a clear ending", "Add action or dialogue under every panel", "Hand in the animatic MP4 and the editable project"],
    ["video", "project"]
  )
};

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

// ../2Dope/beta/src/core/anim.ts
var LINEAR = { interp: "linear", slope: 1, influence: 1 / 3 };
var EASED = { interp: "bezier", slope: 0, influence: 1 / 3 };
var HOLD = { interp: "hold", slope: 0, influence: 1 / 3 };

// ../2Dope/beta/src/core/effects.ts
var PAPER_FINISHES = [
  { id: "newsprint", label: "Comic Newsprint", amount: 59, size: 16 },
  { id: "cold-press", label: "Cold Press Paper", amount: 68, size: 14 },
  { id: "recycled-kraft", label: "Recycled Kraft", amount: 72, size: 20 },
  { id: "gesso", label: "Brushed Gesso", amount: 53, size: 19 },
  { id: "riso-paper", label: "Thin Riso Paper", amount: 52, size: 12 },
  { id: "riso-dry", label: "Dry Riso Ink", amount: 82, size: 21 }
];
var TEXTURE_STYLES = [
  { id: "paper", label: "Paper" },
  { id: "hatch", label: "Hatch" },
  { id: "dots", label: "Dots" },
  { id: "weave", label: "Canvas" },
  ...PAPER_FINISHES
];
var EFFECT_TYPES = [
  {
    id: "boil",
    label: "Line boil",
    hint: "Lines wiggle a little every few frames, like hand-drawn animation",
    target: "line",
    amount: 1.6,
    size: 22,
    hold: 2,
    amountRange: [0, 16],
    sizeRange: [4, 160],
    amountLabel: "Amount",
    sizeLabel: "Size",
    amountUnit: " px",
    sizeUnit: " px",
    animated: true,
    extras: [{ key: "direction", label: "Wobble", kind: "choice", options: [{ id: "both", label: "Both ways" }, { id: "horizontal", label: "Sideways" }, { id: "vertical", label: "Up and down" }], def: "both" }]
  },
  { id: "roughen", label: "Roughen edges", hint: "Edges crumble and break up a little, like dry ink or a photocopy (roughen edges)", target: "line", amount: 3, size: 34, hold: 2, amountRange: [0, 20], sizeRange: [8, 160], amountLabel: "Roughness", sizeLabel: "Size", amountUnit: " px", sizeUnit: " px", animated: true },
  {
    id: "turbulence",
    label: "Ripple",
    hint: "Swirling, rippling warp: heat haze, water, wobbly shapes (turbulent displace)",
    target: "layer",
    amount: 6,
    size: 90,
    hold: 2,
    amountRange: [0, 40],
    sizeRange: [8, 300],
    amountLabel: "Amount",
    sizeLabel: "Size",
    amountUnit: " px",
    sizeUnit: " px",
    animated: true,
    extras: [{ key: "direction", label: "Ripple", kind: "choice", options: [{ id: "both", label: "Both ways" }, { id: "horizontal", label: "Sideways" }, { id: "vertical", label: "Up and down" }], def: "both" }]
  },
  {
    id: "grain",
    label: "Film grain",
    hint: "Tiny specks in the paint that change every frame, like old film (noise)",
    target: "layer",
    amount: 35,
    size: 2,
    hold: 1,
    amountRange: [0, 100],
    sizeRange: [1, 16],
    amountLabel: "Strength",
    sizeLabel: "Speck",
    amountUnit: "%",
    sizeUnit: " px",
    animated: true,
    extras: [
      { key: "look", label: "Look", kind: "choice", options: [{ id: "erase", label: "Rubbed-out specks" }, { id: "speckle", label: "Light and dark specks" }], def: "erase" },
      { key: "mono", label: "Grey specks (off: coloured)", kind: "toggle", def: true }
    ]
  },
  {
    id: "blur",
    label: "Gaussian blur",
    hint: "Softens the layer like a camera out of focus, or a dreamy glow (Gaussian blur)",
    target: "layer",
    amount: 6,
    size: 0,
    hold: 1,
    amountRange: [0, 40],
    sizeRange: [0, 0],
    amountLabel: "Blur",
    sizeLabel: "Size",
    amountUnit: " px",
    sizeUnit: " px",
    animated: false,
    extras: [
      { key: "direction", label: "Blur", kind: "choice", options: [{ id: "both", label: "All round" }, { id: "horizontal", label: "Sideways only" }, { id: "vertical", label: "Up and down only" }], def: "both" },
      { key: "mix", label: "Amount of blur", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 100 }
    ]
  },
  {
    id: "echo",
    label: "Echo",
    hint: "Leave fading copies of earlier artwork frames behind the current layer.",
    target: "layer",
    amount: 45,
    size: 3,
    hold: 1,
    amountRange: [0, 100],
    sizeRange: [1, 6],
    amountLabel: "Fade per copy",
    sizeLabel: "Copies",
    amountUnit: "%",
    sizeUnit: "",
    animated: false,
    extras: [
      { key: "spacing", label: "Frame spacing", kind: "range", min: 1, max: 12, step: 1, unit: " frames", def: 1 },
      { key: "decay", label: "Fade", kind: "choice", options: [{ id: "fast", label: "Fast (each copy fades more)" }, { id: "even", label: "Even (steady steps)" }], def: "fast" },
      { key: "tint", label: "Tint the copies", kind: "range", min: 0, max: 100, step: 5, unit: "%", def: 0 },
      { key: "tintColor", label: "Tint colour", kind: "color", def: "#4aa3ff" }
    ]
  },
  { id: "motionblur", label: "Motion blur", hint: "Smear the current drawing along the layer\u2019s animated movement, rotation and scale. Shutter 50% is a film camera\u2019s usual 180\xB0 shutter; 100% is 360\xB0.", target: "layer", amount: 50, size: 5, hold: 1, amountRange: [0, 100], sizeRange: [2, 6], amountLabel: "Shutter", sizeLabel: "Samples", amountUnit: "% of frame", sizeUnit: "", animated: false },
  {
    id: "shadow",
    label: "Drop shadow",
    hint: "A shadow behind the art, offset and softened, like a sticker or a cut-out (drop shadow)",
    target: "layer",
    amount: 5,
    size: 0,
    hold: 1,
    amountRange: [0, 120],
    sizeRange: [0, 100],
    amountLabel: "Distance",
    sizeLabel: "Softness",
    amountUnit: " px",
    sizeUnit: " px",
    animated: false,
    extras: [
      { key: "angle", label: "Direction", kind: "range", min: 0, max: 360, step: 5, unit: "\xB0", def: 135 },
      { key: "opacity", label: "Opacity", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 },
      { key: "color", label: "Colour", kind: "color", def: "#000000" },
      { key: "only", label: "Shadow only", kind: "toggle", def: false }
    ],
    pad: (e) => e.amount + 1.5 * e.size + 2
  },
  {
    id: "glow",
    label: "Glow",
    hint: "The bright parts shine and bloom into their surroundings (glow)",
    target: "layer",
    amount: 10,
    size: 0,
    hold: 1,
    amountRange: [0, 100],
    sizeRange: [0, 0],
    amountLabel: "Radius",
    sizeLabel: "Size",
    amountUnit: " px",
    sizeUnit: " px",
    animated: false,
    extras: [
      { key: "threshold", label: "Threshold", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 60 },
      { key: "intensity", label: "Intensity", kind: "range", min: 0, max: 4, step: 0.1, unit: "\xD7", def: 1 },
      { key: "composite", label: "Original", kind: "choice", options: [{ id: "top", label: "On top" }, { id: "behind", label: "Behind" }, { id: "none", label: "Glow only" }], def: "top" },
      { key: "tint", label: "Tint the glow", kind: "range", min: 0, max: 100, step: 5, unit: "%", def: 0 },
      { key: "tintColor", label: "Glow colour", kind: "color", def: "#ffd36e" }
    ],
    pad: (e) => 1.5 * e.amount + 2
  },
  {
    id: "dirblur",
    label: "Directional blur",
    hint: "Streaks along one direction, like something moving fast (directional blur)",
    target: "layer",
    amount: 10,
    size: 0,
    hold: 1,
    amountRange: [0, 100],
    sizeRange: [0, 0],
    amountLabel: "Length",
    sizeLabel: "Size",
    amountUnit: " px",
    sizeUnit: " px",
    animated: false,
    extras: [{ key: "angle", label: "Direction", kind: "range", min: 0, max: 180, step: 5, unit: "\xB0", def: 0 }],
    pad: (e) => e.amount / 2 + 2
  },
  {
    id: "radialblur",
    label: "Radial blur",
    hint: "Spins around a centre or zooms out from it: impacts, speed, a dizzy look (radial blur)",
    target: "layer",
    amount: 10,
    size: 0,
    hold: 1,
    amountRange: [0, 100],
    sizeRange: [0, 0],
    amountLabel: "Amount",
    sizeLabel: "Size",
    amountUnit: "",
    sizeUnit: " px",
    animated: false,
    extras: [
      { key: "mode", label: "Type", kind: "choice", options: [{ id: "spin", label: "Spin" }, { id: "zoom", label: "Zoom" }], def: "spin" },
      { key: "cx", label: "Centre across", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 },
      { key: "cy", label: "Centre down", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 }
    ]
  },
  {
    id: "posterize",
    label: "Posterize",
    hint: "Fewer shades of each colour: flat, poster-like bands (posterize)",
    target: "layer",
    amount: 6,
    size: 0,
    hold: 1,
    amountRange: [2, 32],
    sizeRange: [0, 0],
    amountLabel: "Levels",
    sizeLabel: "Size",
    amountUnit: "",
    sizeUnit: "",
    animated: false,
    extras: [{ key: "mix", label: "Amount of effect", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 100 }]
  },
  {
    id: "mosaic",
    label: "Mosaic",
    hint: "Big square blocks of colour, like a censored or low-res picture (mosaic)",
    target: "layer",
    amount: 10,
    size: 10,
    hold: 1,
    amountRange: [1, 200],
    sizeRange: [1, 200],
    amountLabel: "Blocks across",
    sizeLabel: "Blocks down",
    amountUnit: "",
    sizeUnit: "",
    animated: false,
    extras: [{ key: "sharp", label: "Sharp colours", kind: "toggle", def: false }, { key: "hard", label: "Hard edges", kind: "toggle", def: false }]
  },
  {
    id: "edges",
    label: "Find edges",
    hint: "Only the outlines stay, like a pencil tracing of the picture (find edges)",
    target: "layer",
    amount: 0,
    size: 0,
    hold: 1,
    amountRange: [0, 100],
    sizeRange: [0, 0],
    amountLabel: "Mix with original",
    sizeLabel: "Size",
    amountUnit: "%",
    sizeUnit: "",
    animated: false,
    extras: [
      { key: "width", label: "Line width", kind: "range", min: 1, max: 6, step: 1, unit: " px", def: 1 },
      { key: "color", label: "Line colour", kind: "color", def: "#000000" },
      { key: "bg", label: "Paper colour", kind: "color", def: "#ffffff" },
      { key: "clear", label: "Lines only (no paper)", kind: "toggle", def: false },
      { key: "invert", label: "Swap line and paper", kind: "toggle", def: false }
    ]
  },
  {
    id: "threshold",
    label: "Threshold",
    hint: "Every colour becomes black or white, like a photocopy (threshold)",
    target: "layer",
    amount: 128,
    size: 0,
    hold: 1,
    amountRange: [0, 255],
    sizeRange: [0, 0],
    amountLabel: "Level",
    sizeLabel: "Size",
    amountUnit: "",
    sizeUnit: "",
    animated: false,
    extras: [
      { key: "dark", label: "Dark colour", kind: "color", def: "#000000" },
      { key: "light", label: "Light colour", kind: "color", def: "#ffffff" },
      { key: "softness", label: "Soft edge", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 0 }
    ]
  },
  {
    id: "twirl",
    label: "Twirl",
    hint: "Swirls the middle around like water going down a drain (twirl)",
    target: "layer",
    amount: 90,
    size: 30,
    hold: 1,
    amountRange: [-720, 720],
    sizeRange: [1, 100],
    amountLabel: "Angle",
    sizeLabel: "Radius",
    amountUnit: "\xB0",
    sizeUnit: "%",
    animated: false,
    extras: [
      { key: "cx", label: "Centre across", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 },
      { key: "cy", label: "Centre down", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 }
    ]
  },
  {
    id: "mirror",
    label: "Mirror",
    hint: "One half reflects onto the other, like a fold or a kaleidoscope (mirror)",
    target: "layer",
    amount: 0,
    size: 0,
    hold: 1,
    amountRange: [0, 360],
    sizeRange: [0, 0],
    amountLabel: "Angle",
    sizeLabel: "Size",
    amountUnit: "\xB0",
    sizeUnit: "",
    animated: false,
    extras: [
      { key: "cx", label: "Centre across", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 },
      { key: "cy", label: "Centre down", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 }
    ]
  },
  {
    id: "offset",
    label: "Offset",
    hint: "Slides the picture and wraps it round the edges: tiling and scrolling backgrounds (offset)",
    target: "layer",
    amount: 0,
    size: 0,
    hold: 1,
    amountRange: [0, 100],
    sizeRange: [0, 0],
    amountLabel: "Mix with original",
    sizeLabel: "Size",
    amountUnit: "%",
    sizeUnit: "",
    animated: false,
    extras: [
      { key: "x", label: "Shift across", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 },
      { key: "y", label: "Shift down", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 }
    ]
  },
  {
    id: "wave",
    label: "Wave warp",
    hint: "Waves run through the picture: water, flags, heat haze (wave warp)",
    target: "layer",
    amount: 10,
    size: 40,
    hold: 1,
    amountRange: [0, 100],
    sizeRange: [1, 500],
    amountLabel: "Height",
    sizeLabel: "Width",
    amountUnit: " px",
    sizeUnit: " px",
    animated: true,
    seeded: false,
    extras: [
      { key: "shape", label: "Wave", kind: "choice", options: [{ id: "sine", label: "Smooth" }, { id: "triangle", label: "Triangle" }, { id: "square", label: "Square" }, { id: "saw", label: "Saw" }], def: "sine" },
      { key: "angle", label: "Direction", kind: "range", min: 0, max: 360, step: 5, unit: "\xB0", def: 90 },
      { key: "speed", label: "Speed", kind: "range", min: -5, max: 5, step: 0.1, unit: " waves/s", def: 1 },
      { key: "phase", label: "Phase", kind: "range", min: 0, max: 360, step: 5, unit: "\xB0", def: 0 },
      { key: "pin", label: "Pin the edges", kind: "toggle", def: false }
    ],
    pad: (e) => e.amount + 2
  },
  {
    id: "fringe",
    label: "Fringe",
    hint: "Fading copies trail off one side of the art, like an echo or a smear (fringe)",
    target: "layer",
    amount: 8,
    size: 4,
    hold: 1,
    amountRange: [0, 40],
    sizeRange: [1, 8],
    amountLabel: "Offset",
    sizeLabel: "Copies",
    amountUnit: " px",
    sizeUnit: "",
    animated: false,
    extras: [
      { key: "dir", label: "Direction", kind: "choice", options: [["0", "\u2191"], ["45", "\u2197"], ["90", "\u2192"], ["135", "\u2198"], ["180", "\u2193"], ["225", "\u2199"], ["270", "\u2190"], ["315", "\u2196"]].map(([id, label]) => ({ id, label })), def: "90" },
      { key: "falloff", label: "Falloff", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 70 }
    ],
    pad: (e) => e.amount + 2
  },
  {
    id: "tv",
    label: "Retro TV",
    hint: "An old TV or VHS tape: static, colour that slips off the lines, rolling picture (analog signal)",
    target: "layer",
    amount: 100,
    size: 24,
    hold: 1,
    amountRange: [0, 100],
    sizeRange: [4, 120],
    amountLabel: "Strength",
    sizeLabel: "Noise size",
    amountUnit: "%",
    sizeUnit: " px",
    animated: true,
    extras: [
      { key: "static", label: "Static", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 6 },
      { key: "chromaLoss", label: "Chroma loss", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 30 },
      { key: "chromaShift", label: "Chroma shift", kind: "range", min: 0, max: 8, step: 0.5, unit: " px", def: 2 },
      { key: "phase", label: "Phase offset", kind: "range", min: 0, max: 360, step: 15, unit: "\xB0", def: 0 },
      { key: "scanBlur", label: "Scanline blur", kind: "range", min: 0, max: 8, step: 1, unit: " px", def: 0 },
      { key: "roll", label: "Roll", kind: "range", min: -4, max: 4, step: 0.5, unit: " rows/frame", def: 0 },
      { key: "speed", label: "Distortion speed", kind: "range", min: 0, max: 8, step: 0.5, unit: "", def: 2 }
    ]
  },
  {
    id: "vignette",
    label: "Vignette",
    hint: "Darker (or lighter) towards the edges of the frame, like an old lens (vignette)",
    target: "layer",
    amount: 50,
    size: 60,
    hold: 1,
    amountRange: [-100, 100],
    sizeRange: [1, 100],
    amountLabel: "Amount",
    sizeLabel: "Size",
    amountUnit: "%",
    sizeUnit: "%",
    animated: false,
    extras: [
      { key: "softness", label: "Softness", kind: "range", min: 1, max: 100, step: 1, unit: "%", def: 50 },
      { key: "color", label: "Colour (when darker)", kind: "color", def: "#000000" },
      { key: "round", label: "Roundness", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 },
      { key: "cx", label: "Centre across", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 },
      { key: "cy", label: "Centre down", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 }
    ]
  },
  { id: "texture", label: "Texture", hint: "Paper tooth, print grain, hatching and weave in the paint. Start with Colour.", target: "fill", amount: 60, size: 14, hold: 1, amountRange: [0, 100], sizeRange: [3, 80], amountLabel: "Strength", sizeLabel: "Scale", amountUnit: "%", sizeUnit: " px", animated: false },
  {
    id: "dither",
    label: "Retro pixels",
    hint: "Old-console look: chunky pixels and a few colours, mixed with a dot pattern (dither)",
    target: "layer",
    amount: 100,
    size: 2,
    hold: 1,
    amountRange: [0, 100],
    sizeRange: [1, 16],
    amountLabel: "Mix",
    sizeLabel: "Pixel size",
    amountUnit: "%",
    sizeUnit: " px",
    animated: false,
    extras: [
      { key: "tr", label: "Red threshold", kind: "range", min: -100, max: 100, step: 1, unit: "", def: 0 },
      { key: "tg", label: "Green threshold", kind: "range", min: -100, max: 100, step: 1, unit: "", def: 0 },
      { key: "tb", label: "Blue threshold", kind: "range", min: -100, max: 100, step: 1, unit: "", def: 0 },
      { key: "hard", label: "Hard edges", kind: "toggle", def: false },
      { key: "pageAnchor", label: "Page-anchored ordered pattern", kind: "toggle", def: false },
      { key: "threshold", label: "Luminance threshold", kind: "range", min: -100, max: 100, step: 1, unit: "", def: 0 },
      { key: "patternStrength", label: "Pattern strength", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 100 },
      { key: "patternScale", label: "Pattern scale", kind: "range", min: 1, max: 8, step: 1, unit: "", def: 1 },
      { key: "motion", label: "Pattern motion", kind: "choice", options: [{ id: "static", label: "Static" }, { id: "pulse", label: "Threshold pulse" }], def: "static" },
      { key: "motionAmount", label: "Pulse strength", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 20 },
      { key: "cycle", label: "Pulse cycle", kind: "number", min: 1, max: 36e3, unit: " frames", def: 24 }
    ],
    frameDependent: (e) => param(e, "motion") === "pulse" && Number(param(e, "motionAmount")) > 0
  },
  {
    id: "fill",
    label: "Fill",
    hint: "Recolour everything visible, keeping its shape and soft edges (fill)",
    target: "layer",
    amount: 100,
    size: 0,
    hold: 1,
    amountRange: [0, 100],
    sizeRange: [0, 0],
    amountLabel: "Opacity",
    sizeLabel: "Size",
    amountUnit: "%",
    sizeUnit: "",
    animated: false,
    seeded: false,
    extras: [
      { key: "color", label: "Colour", kind: "color", def: "#e24b4a" },
      { key: "mode", label: "Mode", kind: "choice", options: [{ id: "replace", label: "Replace" }, { id: "tint", label: "Tint (keep shading)" }, { id: "multiply", label: "Multiply" }], def: "replace" }
    ]
  },
  {
    id: "outline",
    label: "Outline",
    hint: "Coloured lines around the edge of the art: one, or many that repeat and cycle colours (stroke)",
    target: "layer",
    amount: 4,
    size: 0,
    hold: 1,
    amountRange: [0, 60],
    sizeRange: [0, 20],
    amountLabel: "Width",
    sizeLabel: "Softness",
    amountUnit: " px",
    sizeUnit: " px",
    animated: false,
    seeded: false,
    extras: [
      { key: "color", label: "Colour", kind: "color", def: "#000000" },
      { key: "position", label: "Position", kind: "choice", options: [{ id: "outside", label: "Outside" }, { id: "centre", label: "Centre" }, { id: "inside", label: "Inside" }], def: "outside" },
      { key: "mode", label: "Mode", kind: "choice", options: [{ id: "around", label: "Around" }, { id: "trail", label: "Trail" }], def: "around" },
      { key: "count", label: "Lines", kind: "range", min: 1, max: 24, step: 1, unit: "", def: 1 },
      { key: "every", label: "Trail spacing", kind: "range", min: 1, max: 12, step: 1, unit: " frames", def: 2 },
      { key: "gap", label: "Gap", kind: "range", min: 0, max: 60, step: 1, unit: " px", def: 4 },
      { key: "taper", label: "Taper", kind: "range", min: 0, max: 100, step: 5, unit: "%", def: 0 },
      { key: "fade", label: "Fade out", kind: "range", min: 0, max: 100, step: 5, unit: "%", def: 0 },
      { key: "palette", label: "Colours", kind: "choice", options: [{ id: "one", label: "One colour" }, { id: "rainbow", label: "Rainbow" }, { id: "fire", label: "Fire" }, { id: "neon", label: "Neon" }, { id: "mono", label: "Mono" }, { id: "custom", label: "Custom (4)" }], def: "one" },
      { key: "color2", label: "Colour 2", kind: "color", def: "#ffffff" },
      { key: "color3", label: "Colour 3", kind: "color", def: "#378add" },
      { key: "color4", label: "Colour 4", kind: "color", def: "#e24b4a" },
      { key: "cycle", label: "Cycle", kind: "range", min: -20, max: 20, step: 0.5, unit: " lines/s", def: 0 },
      { key: "shift", label: "Colour offset", kind: "range", min: 0, max: 24, step: 0.1, unit: "", def: 0 },
      { key: "paint", label: "Paint", kind: "choice", options: [{ id: "solid", label: "Solid" }, { id: "gradient", label: "Gradient" }, { id: "hatch", label: "Hatch" }, { id: "dots", label: "Dots" }, { id: "weave", label: "Canvas" }, { id: "picture", label: "Picture" }], def: "solid" },
      { key: "paintScale", label: "Paint size", kind: "range", min: 2, max: 64, step: 1, unit: " px", def: 6 },
      { key: "picture", label: "Picture", kind: "asset", def: "" },
      { key: "pictureSize", label: "Picture size", kind: "range", min: 5, max: 400, step: 5, unit: "%", def: 100 },
      { key: "accent", label: "Line to change", kind: "range", min: 0, max: 24, step: 1, unit: "", def: 0 },
      { key: "accentEvery", label: "Repeat every", kind: "range", min: 0, max: 12, step: 1, unit: " lines", def: 0 },
      { key: "accentColor", label: "Its colour", kind: "color", def: "#ffd23f" },
      { key: "accentWidth", label: "Its width", kind: "range", min: 25, max: 400, step: 5, unit: "%", def: 100 },
      { key: "corners", label: "Corners", kind: "choice", options: [{ id: "round", label: "Round" }, { id: "square", label: "Square" }], def: "round" },
      { key: "blend", label: "Blend", kind: "choice", options: [{ id: "normal", label: "Normal" }, { id: "add", label: "Add" }, { id: "screen", label: "Screen" }, { id: "multiply", label: "Multiply" }], def: "normal" },
      { key: "only", label: "Outline only", kind: "toggle", def: false }
    ],
    pad: (e) => outlineReach(e) + e.size + 2,
    frameDependent: (e) => Number(param(e, "cycle")) !== 0 && (Math.round(Number(param(e, "count"))) > 1 || param(e, "palette") !== "one" || param(e, "mode") === "trail")
  },
  {
    id: "glitch",
    label: "Glitch",
    hint: "Bands of the picture slide sideways and split into colour fringes, then change: a broken screen or signal",
    target: "layer",
    amount: 24,
    size: 10,
    hold: 2,
    amountRange: [0, 200],
    sizeRange: [2, 80],
    amountLabel: "Slide",
    sizeLabel: "Band height",
    amountUnit: " px",
    sizeUnit: " px",
    animated: true,
    seeded: true,
    extras: [
      { key: "chance", label: "Bands glitching", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 40 },
      { key: "split", label: "Colour split", kind: "range", min: 0, max: 30, step: 1, unit: " px", def: 5 }
    ],
    pad: (e) => Math.ceil(e.amount + 1.5 * Number(param(e, "split")) + 2)
  },
  {
    id: "rgbsplit",
    label: "RGB split",
    hint: "Red slides one way and blue the other, leaving colour fringes along an angle. Key Distance to make it pulse",
    target: "layer",
    amount: 6,
    size: 0,
    hold: 1,
    amountRange: [0, 60],
    sizeRange: [0, 0],
    amountLabel: "Distance",
    sizeLabel: "Size",
    amountUnit: " px",
    sizeUnit: "",
    animated: false,
    extras: [
      { key: "mode", label: "Split", kind: "choice", options: [{ id: "line", label: "Along a direction" }, { id: "radial", label: "Out from the middle (lens)" }], def: "line" },
      { key: "angle", label: "Direction", kind: "range", min: 0, max: 360, step: 5, unit: "\xB0", def: 0 }
    ],
    pad: (e) => e.amount + 2
  },
  {
    id: "shake",
    label: "Camera shake",
    hint: "The whole layer jitters like a shaken camera. Key Strength up and down for an impact or an explosion",
    target: "layer",
    amount: 8,
    size: 0,
    hold: 1,
    amountRange: [0, 80],
    sizeRange: [0, 0],
    amountLabel: "Strength",
    sizeLabel: "Size",
    amountUnit: " px",
    sizeUnit: "",
    animated: true,
    seeded: true,
    extras: [
      { key: "turn", label: "Turn", kind: "range", min: 0, max: 10, step: 0.5, unit: "\xB0", def: 0 },
      { key: "smooth", label: "Smoothness", kind: "range", min: 0, max: 100, step: 5, unit: "%", def: 0 }
    ],
    pad: (e) => e.amount + 2
  },
  {
    id: "longshadow",
    label: "Long shadow",
    hint: "A flat shadow stretches away from the art, the poster and icon look",
    target: "layer",
    amount: 80,
    size: 0,
    hold: 1,
    amountRange: [0, 600],
    sizeRange: [0, 0],
    amountLabel: "Length",
    sizeLabel: "Size",
    amountUnit: " px",
    sizeUnit: "",
    animated: false,
    extras: [
      { key: "angle", label: "Direction", kind: "range", min: 0, max: 360, step: 5, unit: "\xB0", def: 135 },
      { key: "opacity", label: "Opacity", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 60 },
      { key: "color", label: "Colour", kind: "color", def: "#000000" }
    ],
    pad: (e) => e.amount + 2
  },
  {
    id: "duotone",
    label: "Duotone",
    hint: "Dark parts take one colour and light parts another, for a bold two-colour poster look",
    target: "layer",
    amount: 100,
    size: 0,
    hold: 1,
    amountRange: [0, 100],
    sizeRange: [0, 0],
    amountLabel: "Mix",
    sizeLabel: "Size",
    amountUnit: "%",
    sizeUnit: "",
    animated: false,
    extras: [
      { key: "dark", label: "Dark colour", kind: "color", def: "#1b1464" },
      { key: "light", label: "Light colour", kind: "color", def: "#ffd36e" },
      { key: "balance", label: "Balance", kind: "range", min: -50, max: 50, step: 1, unit: "%", def: 0 }
    ]
  },
  {
    id: "wipe",
    label: "Wipe",
    hint: "Hide or reveal the layer with a moving edge, a turning clock hand or a closing circle. Key Completion from 0 to 100%",
    target: "layer",
    amount: 0,
    size: 0,
    hold: 1,
    amountRange: [0, 100],
    sizeRange: [0, 0],
    amountLabel: "Completion",
    sizeLabel: "Size",
    amountUnit: "%",
    sizeUnit: "",
    animated: false,
    extras: [
      { key: "style", label: "Style", kind: "choice", options: [{ id: "line", label: "Line" }, { id: "clock", label: "Clock" }, { id: "iris", label: "Iris" }, { id: "shape", label: "Shape" }], def: "line" },
      { key: "shape", label: "Shape", kind: "choice", options: [{ id: "diamond", label: "Diamond" }, { id: "square", label: "Square" }, { id: "star", label: "Star" }, { id: "heart", label: "Heart" }], def: "star" },
      { key: "angle", label: "Direction", kind: "range", min: 0, max: 360, step: 5, unit: "\xB0", def: 90 },
      { key: "feather", label: "Feather", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 0 },
      { key: "invert", label: "Invert", kind: "toggle", def: false }
    ]
  },
  {
    id: "halftone",
    label: "Halftone",
    hint: "The picture turns into a grid of comic-book dots: bigger where it is darker. Choose ink or colour dots",
    target: "layer",
    amount: 8,
    size: 0,
    hold: 1,
    amountRange: [3, 40],
    sizeRange: [0, 0],
    amountLabel: "Dot size",
    sizeLabel: "Size",
    amountUnit: " px",
    sizeUnit: "",
    animated: false,
    extras: [
      { key: "angle", label: "Grid angle", kind: "range", min: 0, max: 90, step: 5, unit: "\xB0", def: 45 },
      { key: "look", label: "Dots", kind: "choice", options: [{ id: "ink", label: "Ink" }, { id: "colour", label: "Colour" }], def: "ink" },
      { key: "color", label: "Ink colour", kind: "color", def: "#000000" },
      { key: "invert", label: "Bigger where it is light", kind: "toggle", def: false },
      { key: "mix", label: "Keep the picture", kind: "range", min: 0, max: 100, step: 5, unit: "%", def: 0 }
    ]
  },
  {
    id: "starglow",
    label: "Starglow",
    hint: "Streaks of light run out from the bright parts, like a sparkle or a star filter on a lens",
    target: "layer",
    amount: 40,
    size: 0,
    hold: 1,
    amountRange: [0, 200],
    sizeRange: [0, 0],
    amountLabel: "Length",
    sizeLabel: "Size",
    amountUnit: " px",
    sizeUnit: "",
    animated: false,
    extras: [
      { key: "threshold", label: "Brightness needed", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 70 },
      { key: "intensity", label: "Intensity", kind: "range", min: 0.2, max: 4, step: 0.1, unit: "\xD7", def: 1 },
      { key: "rays", label: "Points", kind: "choice", options: [{ id: "4", label: "4" }, { id: "6", label: "6" }, { id: "8", label: "8" }, { id: "12", label: "12" }], def: "4" },
      { key: "angle", label: "Turn", kind: "range", min: 0, max: 90, step: 5, unit: "\xB0", def: 0 },
      { key: "tint", label: "Tint the streaks", kind: "range", min: 0, max: 100, step: 5, unit: "%", def: 0 },
      { key: "tintColor", label: "Streak colour", kind: "color", def: "#fff6c8" },
      { key: "composite", label: "Original", kind: "choice", options: [{ id: "top", label: "Keep it" }, { id: "none", label: "Streaks only" }], def: "top" }
    ],
    pad: (e) => e.amount + 2
  },
  {
    id: "spotblur",
    label: "Spot blur",
    hint: "A lens blur: bright spots spread into soft discs, like an out-of-focus photo",
    target: "layer",
    amount: 12,
    size: 0,
    hold: 1,
    amountRange: [0, 60],
    sizeRange: [0, 0],
    amountLabel: "Radius",
    sizeLabel: "Size",
    amountUnit: " px",
    sizeUnit: "",
    animated: false,
    extras: [
      { key: "highlights", label: "Bright discs", kind: "range", min: 0, max: 300, step: 10, unit: "%", def: 80 },
      { key: "threshold", label: "Brightness needed", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 70 },
      { key: "shape", label: "Disc shape", kind: "choice", options: [{ id: "disc", label: "Round" }, { id: "hex", label: "Six-sided" }], def: "disc" }
    ],
    pad: (e) => e.amount + 2
  },
  {
    id: "gradient",
    label: "Gradient background",
    hint: "A smooth blend of two colours across the page, behind your art: a sky, a sunset or a colour wash. Works on an empty layer too",
    target: "layer",
    amount: 100,
    size: 0,
    hold: 1,
    amountRange: [0, 100],
    sizeRange: [0, 0],
    amountLabel: "Opacity",
    sizeLabel: "Size",
    amountUnit: "%",
    sizeUnit: "",
    animated: false,
    extras: [
      { key: "color", label: "Colour", kind: "color", def: "#ffb36b" },
      { key: "color2", label: "Second colour", kind: "color", def: "#4b2e83" },
      { key: "kind", label: "Shape", kind: "choice", options: [{ id: "linear", label: "Straight" }, { id: "radial", label: "Circle" }], def: "linear" },
      { key: "angle", label: "Direction", kind: "range", min: 0, max: 360, step: 5, unit: "\xB0", def: 0 },
      { key: "cx", label: "Circle centre across", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 },
      { key: "cy", label: "Circle centre down", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 },
      { key: "radius", label: "Circle size", kind: "range", min: 5, max: 200, step: 1, unit: "%", def: 100 },
      { key: "soft", label: "Soft blend (ease in and out)", kind: "toggle", def: true },
      { key: "where", label: "Gradient", kind: "choice", options: [{ id: "behind", label: "Behind the art" }, { id: "only", label: "Alone (hides the art)" }], def: "behind" }
    ]
  },
  {
    id: "drawon",
    label: "Draw on",
    hint: "Vector lines draw themselves along their path, or a short piece of each line travels along it, with tapered ends. Set Start and End for a piece; key End from 0 to 100% to draw a line on; Travel moves it with no keys",
    target: "line",
    amount: 35,
    size: 0,
    hold: 1,
    amountRange: [0, 100],
    sizeRange: [0, 100],
    amountLabel: "End",
    sizeLabel: "Start",
    amountUnit: "%",
    sizeUnit: "%",
    animated: false,
    frameDependent: (e) => Number(param(e, "travel")) !== 0,
    extras: [
      { key: "offset", label: "Offset", kind: "range", min: -200, max: 200, step: 1, unit: "%", def: 0 },
      { key: "travel", label: "Travel per second", kind: "range", min: -400, max: 400, step: 5, unit: "%", def: 60 },
      { key: "taper", label: "Tapered ends", kind: "range", min: 0, max: 200, step: 1, unit: " px", def: 24 },
      { key: "mode", label: "Lines", kind: "choice", options: [{ id: "each", label: "All at once" }, { id: "order", label: "One after another" }], def: "each" },
      { key: "loop", label: "Loop round the path", kind: "toggle", def: true },
      // the Repeater: echoing copies behind the line
      { key: "copies", label: "Copies", kind: "range", min: 1, max: 12, step: 1, unit: "", def: 1, simple: true },
      { key: "copyX", label: "Copy offset across", kind: "range", min: -200, max: 200, step: 1, unit: " px", def: 0 },
      { key: "copyY", label: "Copy offset down", kind: "range", min: -200, max: 200, step: 1, unit: " px", def: 0 },
      { key: "copyScale", label: "Copy size", kind: "range", min: 50, max: 150, step: 1, unit: "%", def: 100 },
      { key: "copyTurn", label: "Copy turn", kind: "range", min: -90, max: 90, step: 1, unit: "\xB0", def: 0 },
      { key: "copyFade", label: "Copy fade", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 30 },
      { key: "copyDelay", label: "Copy delay", kind: "range", min: 0, max: 24, step: 1, unit: " frames", def: 0 },
      { key: "depth", label: "Depth", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 0 },
      { key: "pivotX", label: "Centre across", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 },
      { key: "pivotY", label: "Centre down", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 }
    ],
    pad: (e) => Math.min(800, Math.ceil(Math.max(0, Math.round(Number(param(e, "copies")) || 1) - 1) * Math.hypot(Number(param(e, "copyX")) || 0, Number(param(e, "copyY")) || 0)))
  },
  {
    id: "blinds",
    label: "Venetian blinds",
    hint: "Slats close across the layer to hide it or open to reveal it (Venetian blinds)",
    target: "layer",
    amount: 0,
    size: 30,
    hold: 1,
    amountRange: [0, 100],
    sizeRange: [2, 400],
    amountLabel: "Completion",
    sizeLabel: "Slat width",
    amountUnit: "%",
    sizeUnit: " px",
    animated: false,
    seeded: true,
    extras: [
      { key: "angle", label: "Direction", kind: "range", min: 0, max: 360, step: 1, unit: "\xB0", def: 0 },
      { key: "feather", label: "Feather", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 0 },
      { key: "style", label: "Style", kind: "choice", options: [{ id: "wipe", label: "Wipe" }, { id: "split", label: "Split" }, { id: "iris", label: "Iris" }], def: "wipe" },
      { key: "stagger", label: "Stagger", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 0 },
      { key: "order", label: "Order", kind: "choice", options: [{ id: "forward", label: "Forward" }, { id: "reverse", label: "Reverse" }, { id: "middle", label: "Middle out" }, { id: "random", label: "Random" }], def: "forward" },
      { key: "scroll", label: "Scroll", kind: "range", min: -100, max: 100, step: 1, unit: "%", def: 0 },
      { key: "shade", label: "Shade", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 0 },
      { key: "reveal", label: "Closed slats show colour", kind: "toggle", def: false },
      { key: "color", label: "Slat colour", kind: "color", def: "#222222" },
      { key: "invert", label: "Invert", kind: "toggle", def: false }
    ]
  },
  {
    id: "kaleido",
    label: "Kaleidoscope",
    hint: "Mirrored slices turn the picture into a kaleidoscope pattern (kaleida)",
    target: "layer",
    amount: 6,
    size: 100,
    hold: 1,
    amountRange: [2, 32],
    sizeRange: [10, 400],
    amountLabel: "Segments",
    sizeLabel: "Size",
    amountUnit: "",
    sizeUnit: "%",
    animated: false,
    seeded: false,
    extras: [
      { key: "style", label: "Style", kind: "choice", options: [{ id: "flower", label: "Flower" }, { id: "wheel", label: "Wheel" }, { id: "starlish", label: "Starlish" }, { id: "unfold", label: "Unfold" }, { id: "triangles", label: "Triangles" }], def: "flower" },
      { key: "cx", label: "Centre across", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 },
      { key: "cy", label: "Centre down", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 },
      { key: "rotation", label: "Rotation", kind: "range", min: -360, max: 360, step: 1, unit: "\xB0", def: 0 },
      { key: "source", label: "Source angle", kind: "range", min: 0, max: 360, step: 1, unit: "\xB0", def: 0 },
      { key: "spin", label: "Spin", kind: "range", min: -180, max: 180, step: 1, unit: "\xB0/s", def: 0 },
      { key: "mix", label: "Mix with original", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 0 }
    ],
    frameDependent: (e) => Number(param(e, "spin")) !== 0
  },
  {
    id: "timecode",
    label: "Timecode",
    hint: "Burns a frame counter or timecode into the picture, for animatics, dailies and reviews (timecode, burn-in)",
    target: "layer",
    amount: 48,
    size: 100,
    hold: 1,
    amountRange: [6, 400],
    sizeRange: [0, 100],
    amountLabel: "Text size",
    sizeLabel: "Opacity",
    amountUnit: " px",
    sizeUnit: "%",
    animated: false,
    seeded: false,
    sizeSimple: true,
    extras: [
      { key: "format", label: "Format", kind: "choice", simple: true, options: [{ id: "frames", label: "Frames" }, { id: "secFrames", label: "Sec + frames" }, { id: "timecode", label: "hh:mm:ss:ff" }], def: "timecode" },
      { key: "anchor", label: "Place", kind: "choice", simple: true, options: [["tl", "\u2196"], ["tc", "\u2191"], ["tr", "\u2197"], ["ml", "\u2190"], ["mc", "\xB7"], ["mr", "\u2192"], ["bl", "\u2199"], ["bc", "\u2193"], ["br", "\u2198"]].map(([id, label]) => ({ id, label })), def: "bc" },
      { key: "start", label: "Start at", kind: "number", simple: true, min: -999999, max: 9999999, unit: " frames", def: 0 },
      { key: "prefix", label: "Label", kind: "text", simple: true, def: "", placeholder: "e.g. SC 1 or TC" },
      { key: "from", label: "Count", kind: "choice", options: [{ id: "shot", label: "Shot time" }, { id: "layer", label: "From this layer" }], def: "shot" },
      { key: "color", label: "Colour", kind: "color", simple: true, def: "#ffffff" },
      { key: "box", label: "Backing box", kind: "toggle", def: true },
      { key: "boxColor", label: "Box colour", kind: "color", def: "#000000" },
      { key: "boxOpacity", label: "Box opacity", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 60 },
      { key: "font", label: "Font", kind: "choice", options: [{ id: "mono", label: "Mono" }, { id: "sans", label: "Sans" }, { id: "serif", label: "Serif" }], def: "mono" },
      { key: "x", label: "Move across", kind: "range", min: -100, max: 100, step: 0.5, unit: "%", def: 0 },
      { key: "y", label: "Move down", kind: "range", min: -100, max: 100, step: 0.5, unit: "%", def: 0 },
      { key: "scale", label: "Scale", kind: "range", min: 10, max: 400, step: 1, unit: "%", def: 100 },
      { key: "margin", label: "Edge margin", kind: "range", min: 0, max: 25, step: 0.5, unit: "%", def: 4 }
    ],
    frameDependent: () => true
  },
  {
    id: "soundwave",
    label: "Sound wave",
    hint: "Draws the shot\u2019s sound as a moving wave or spectrum bars; effects after it act on the wave (audio waveform, audio spectrum)",
    target: "layer",
    amount: 80,
    size: 3,
    hold: 1,
    amountRange: [0, 1e3],
    sizeRange: [0.5, 60],
    amountLabel: "Height",
    sizeLabel: "Thickness",
    amountUnit: " px",
    sizeUnit: " px",
    animated: false,
    seeded: false,
    extras: [
      { key: "type", label: "Type", kind: "choice", options: [{ id: "waveform", label: "Waveform" }, { id: "spectrum", label: "Spectrum" }], def: "waveform" },
      { key: "shape", label: "Shape", kind: "choice", options: [{ id: "line", label: "Line" }, { id: "circle", label: "Circle" }], def: "line" },
      { key: "x1", label: "Start across", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 10 },
      { key: "y1", label: "Start down", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 },
      { key: "x2", label: "End across", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 90 },
      { key: "y2", label: "End down", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 },
      { key: "cx", label: "Centre across", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 },
      { key: "cy", label: "Centre down", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 50 },
      { key: "radius", label: "Radius", kind: "range", min: 1, max: 100, step: 1, unit: "%", def: 25 },
      { key: "detail", label: "Detail", kind: "range", min: 8, max: 1024, step: 1, unit: "", def: 128 },
      { key: "softness", label: "Softness", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 0 },
      { key: "look", label: "Look", kind: "choice", options: [{ id: "bars", label: "Bars" }, { id: "lines", label: "Lines" }, { id: "dots", label: "Dots" }], def: "lines" },
      { key: "sides", label: "Sides", kind: "choice", options: [{ id: "up", label: "Up" }, { id: "down", label: "Down" }, { id: "both", label: "Both" }], def: "both" },
      { key: "window", label: "Window", kind: "range", min: 10, max: 1e3, step: 1, unit: " ms", def: 80 },
      { key: "offsetMs", label: "Offset", kind: "range", min: -2e3, max: 2e3, step: 1, unit: " ms", def: 0 },
      { key: "low", label: "Low", kind: "range", min: 20, max: 2e4, step: 1, unit: " Hz", def: 40 },
      { key: "high", label: "High", kind: "range", min: 20, max: 2e4, step: 1, unit: " Hz", def: 4e3 },
      { key: "smoothing", label: "Smoothing", kind: "range", min: 0, max: 100, step: 1, unit: "%", def: 0 },
      { key: "color", label: "Inside colour", kind: "color", def: "#ffffff" },
      { key: "color2", label: "Outside colour", kind: "color", def: "#378add" },
      { key: "over", label: "Over original", kind: "toggle", def: false }
    ],
    pad: (e) => param(e, "shape") === "circle" ? e.amount + e.size : 0,
    frameDependent: () => true
  }
];
var OUTLINE_MAX_REACH = 480;
function outlineReach(e) {
  const count = Math.max(1, Math.round(Number(param(e, "count")) || 1));
  const w = Math.max(0, e.amount), gap = Math.max(0, Number(param(e, "gap")) || 0);
  const accent = Math.round(Number(param(e, "accent")) || 0), every = Math.round(Number(param(e, "accentEvery")) || 0);
  const k = Math.max(1, Number(param(e, "accentWidth")) / 100 || 1);
  const changed = accent > 0 && accent <= count ? every > 0 ? Math.floor((count - accent) / every) + 1 : 1 : 0;
  return Math.min(OUTLINE_MAX_REACH, count * w + (count - 1) * gap + changed * w * (k - 1));
}
function param(e, key) {
  const x = effectDef(e.type).extras?.find((d) => d.key === key);
  const v = e.params?.[key];
  return v !== void 0 ? v : x?.def;
}
function effectDef(type) {
  return EFFECT_TYPES.find((t) => t.id === type) ?? EFFECT_TYPES[0];
}

// ../2Dope/beta/src/lettering/fonts.ts
var MAX_FONT_BYTES = 4 * 1024 * 1024;

// ../2Dope/beta/src/core/vectorshape.ts
function readVectorShape(value) {
  const s = value;
  const color = (v) => v === null || typeof v === "string" && /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(v);
  if (!s || typeof s.path !== "string" || s.path.length > 1e6 || !/^[Mm]/.test(s.path) || /[^MmZzLlHhVvCcSsQqTtAa0-9eE.,+\s-]/.test(s.path)) throw new Error("Invalid imported vector path");
  const nums = s.path.match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi) ?? [];
  if (nums.some((n) => !Number.isFinite(Number(n)) || Math.abs(Number(n)) > 1e7)) throw new Error("Imported vector coordinates are too large");
  if (!color(s.fill) || !color(s.stroke) || !Number.isFinite(s.width) || s.width < 0 || s.width > 1e5 || !Number.isFinite(s.miter) || s.miter < 1 || s.miter > 1e3 || !["nonzero", "evenodd"].includes(s.rule) || !["butt", "round", "square"].includes(s.cap) || !["miter", "round", "bevel"].includes(s.join)) throw new Error("Invalid imported vector paint");
  if (s.group !== void 0 && (typeof s.group !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(s.group))) throw new Error("Invalid vector group");
  return { ...s.group ? { group: s.group } : {}, path: s.path, matrix: [...readMatrix(s.matrix)], fill: s.fill, stroke: s.stroke, width: s.width, rule: s.rule, cap: s.cap, join: s.join, miter: s.miter };
}

// ../2Dope/beta/src/io/schema.ts
var SchemaError = class extends Error {
};
var MAX_POINTS = 2e5;
var TOOLS = ["brush", "eraser", "pen", "fill"];
function isObj(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function num(v, what, min, max) {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw new SchemaError(`${what} must be a number from ${min} to ${max}`);
  return v;
}
function int(v, what, min, max) {
  const n = num(v, what, min, max);
  if (!Number.isInteger(n)) throw new SchemaError(`${what} must be a whole number`);
  return n;
}
function str(v, what, max = 200) {
  if (typeof v !== "string" || v.length > max) throw new SchemaError(`${what} must be text (up to ${max} characters)`);
  return v;
}
function point(v) {
  if (!isObj(v)) throw new SchemaError("a stroke point is not an object");
  const out = {
    x: num(v.x, "point x", -1e6, 1e6),
    y: num(v.y, "point y", -1e6, 1e6),
    pressure: num(v.pressure, "point pressure", 0, 1),
    tiltX: num(v.tiltX ?? 0, "point tiltX", -90, 90),
    tiltY: num(v.tiltY ?? 0, "point tiltY", -90, 90),
    t: num(v.t ?? 0, "point time", 0, 1e9)
  };
  if (v.w !== void 0) out.w = num(v.w, "point width", 0.05, 20);
  if (v.u !== void 0) out.u = num(v.u, "material distance", 0, 1e9);
  if (v.speed !== void 0) out.speed = num(v.speed, "recorded speed", 0, 1);
  return out;
}
function brush(v) {
  if (!isObj(v)) throw new SchemaError("a stroke has no brush settings");
  const base2 = structuredClone(PRESETS[0]);
  const merged = { ...base2, ...v };
  merged.tiltShade = { ...base2.tiltShade, ...isObj(v.tiltShade) ? v.tiltShade : {} };
  for (const k of ["sizeDyn", "opacityDyn", "flowDyn"]) merged[k] = { ...base2[k], ...isObj(v[k]) ? v[k] : {} };
  for (const k of ["size", "hardness", "spacing", "opacity", "flow", "roundness", "angle", "scatter", "grain", "grainScale", "taperStart", "taperEnd", "smoothing"]) {
    if (typeof merged[k] !== "number" || !Number.isFinite(merged[k])) throw new SchemaError(`brush ${k} must be a number`);
  }
  if (v.vectorStyle !== void 0) merged.vectorStyle = readVectorStyle(v.vectorStyle);
  return sanitizeBrushExtras(merged);
}
function stroke(v) {
  if (!isObj(v)) throw new SchemaError("a vector stroke is not an object");
  const tool = v.tool;
  if (typeof tool !== "string" || !TOOLS.includes(tool)) throw new SchemaError("a stroke has an unknown tool");
  if (!Array.isArray(v.points) || v.points.length > MAX_POINTS) throw new SchemaError("a stroke has too many points");
  const color = str(v.color, "stroke color", 9);
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new SchemaError("a stroke color must look like #rrggbb");
  const out = {
    id: str(v.id, "stroke id", 64),
    tool,
    brush: brush(v.brush),
    color,
    seed: int(v.seed, "stroke seed", 0, 4294967295),
    points: v.points.map(point)
  };
  if (v.style !== void 0) {
    if (out.points.length > MAX_STYLE_POINTS) throw new SchemaError("A styled vector has too many samples");
    out.style = readVectorStyle(v.style);
    num(out.brush.size, "vector size", 0.1, 4096);
    num(out.brush.roundness, "vector aspect", 0.01, 1);
    num(out.brush.scatter, "vector scatter", 0, 2);
    num(out.brush.opacity, "vector opacity", 0, 1);
    num(out.brush.flow, "vector flow", 0, 1);
    num(out.brush.spacing, "vector spacing", 0.02, 10);
    num(out.brush.taperStart, "vector start taper", 0, 1e6);
    num(out.brush.taperEnd, "vector end taper", 0, 1e6);
    for (const key of ["sizeDyn", "opacityDyn", "flowDyn"]) {
      const dyn2 = out.brush[key];
      if (!["off", "pressure", "tilt", "speed"].includes(dyn2.control) || typeof dyn2.invert !== "boolean") throw new SchemaError("Invalid vector dynamic control");
      num(dyn2.min, "vector dynamic minimum", 0, 1);
      num(dyn2.curve, "vector dynamic curve", 0.01, 100);
      num(dyn2.jitter, "vector dynamic jitter", 0, 1);
    }
    for (let i = 0; i < out.points.length; i++) {
      const p = out.points[i];
      if (p.u === void 0 || p.speed === void 0 || i && p.u < out.points[i - 1].u) throw new SchemaError("A styled vector is missing ordered material channels");
    }
    if (!out.style.step || ((out.points.at(-1)?.u ?? 0) - (out.points[0]?.u ?? 0)) / out.style.step > MAX_STAMPS) throw new SchemaError("Vector brush work limit exceeded");
  }
  if (v.clips !== void 0) out.clips = readVectorClips(v.clips);
  if (v.controls !== void 0) out.controls = readVectorControls(v.controls, out.points.length);
  if (v.shape !== void 0) out.shape = readVectorShape(v.shape);
  return out;
}

// <stdin>
function paintTwoDopeVectors(ctx, records) {
  const vectors = records.map(stroke);
  assertVectorBudget(vectors);
  for (const rec of vectors) drawVectorStroke(ctx, rec, strokeLength(rec.points));
}
export {
  paintTwoDopeVectors
};
