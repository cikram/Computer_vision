// Accessories and makeup, drawn from the face points. Units are explained in head3d.js.
import { ellipsoid, merge, scene, surface, tube } from "./scene3d.js";

export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const rgba = (hex, a) => `rgba(${rgb(hex).join(",")},${a})`;
const shade = (hex, k) => `rgb(${rgb(hex).map((c) => Math.max(0, Math.min(255, k > 0 ? c + (255 - c) * k : c * (1 + k))) | 0).join(",")})`;
const mix = (a, b, t) => a + (b - a) * t;

/** Smooth closed or open curve through points */
function curve(ctx, pts, closed = true) {
  const n = pts.length;
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (closed) {
    const s = mid(pts[n - 1], pts[0]);
    ctx.moveTo(s[0], s[1]);
    for (let i = 0; i < n; i++) {
      const m = mid(pts[i], pts[(i + 1) % n]);
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]);
    }
    ctx.closePath();
  } else {
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < n - 1; i++) {
      const m = mid(pts[i], pts[i + 1]);
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]);
    }
    ctx.lineTo(pts[n - 1][0], pts[n - 1][1]);
  }
}

const along = (pts, t) => {
  const f = Math.min(0.9999, Math.max(0, t)) * (pts.length - 1);
  const i = Math.floor(f);
  return [mix(pts[i][0], pts[i + 1][0], f - i), mix(pts[i][1], pts[i + 1][1], f - i)];
};

// ------------------------------------------------------------------ glasses
// Lens outlines around their own center, y up, for the lens on the right of the picture: a start point, then Bezier curves
const OUTLINES = {
  aviator: [[-0.245, 0.155], [-0.1, 0.212, 0.15, 0.215, 0.255, 0.16], [0.325, 0.06, 0.3, -0.13, 0.15, -0.215], [0.02, -0.285, -0.165, -0.225, -0.232, -0.04], [-0.262, 0.05, -0.275, 0.115, -0.245, 0.155]],
  square: [[-0.235, 0.14], [-0.2, 0.2, 0.2, 0.212, 0.262, 0.178], [0.305, 0.15, 0.285, -0.06, 0.225, -0.145], [0.17, -0.212, -0.09, -0.212, -0.16, -0.155], [-0.225, -0.09, -0.262, 0.08, -0.235, 0.14]],
  cateye: [[-0.235, 0.09], [-0.12, 0.165, 0.12, 0.185, 0.33, 0.265], [0.365, 0.12, 0.3, -0.09, 0.15, -0.155], [0, -0.2, -0.17, -0.16, -0.225, -0.05], [-0.25, 0, -0.262, 0.05, -0.235, 0.09]],
};
/** Points spread evenly on a lens outline */
function outline(shape, n = 96) {
  if (shape === "round") return Array.from({ length: n }, (_, i) => [0.235 * Math.cos((i / n) * 2 * Math.PI), -0.01 + 0.235 * Math.sin((i / n) * 2 * Math.PI)]);
  const [start, ...curves] = OUTLINES[shape];
  const raw = [];
  let from = start;
  for (const c of curves) {
    const p = [from, c.slice(0, 2), c.slice(2, 4), c.slice(4)];
    for (let i = 0; i < 40; i++) raw.push(bez(p, i / 40));
    from = p[3];
  }
  const length = [0];
  for (let i = 1; i <= raw.length; i++) length.push(length[i - 1] + Math.hypot(raw[i % raw.length][0] - raw[i - 1][0], raw[i % raw.length][1] - raw[i - 1][1]));
  let points = Array.from({ length: n }, (_, k) => {
    const want = (k / n) * length[raw.length];
    let i = length.findIndex((l) => l > want) - 1;
    if (i < 0) i = raw.length - 1;
    const t = (want - length[i]) / (length[i + 1] - length[i] || 1);
    const [a, b] = [raw[i], raw[(i + 1) % raw.length]];
    return [mix(a[0], b[0], t), mix(a[1], b[1], t)];
  });
  for (let r = 0; r < 2; r++) points = points.map((p, i) => [0, 1].map((q) => (points[(i + n - 1) % n][q] + 2 * p[q] + points[(i + 1) % n][q]) / 4)); // round the corners
  return points;
}

const THIN = { aviator: true, round: true };
const HINGE = { aviator: 0.13, round: 0.05, square: 0.13, cateye: 0.21 };
/** From the plane of a lens to the glasses: lenses curve and lean a little around the face */
const place = (side) => ([x, y], z = 0) => {
  const bulge = z - 0.28 * (x * x + y * y);
  const turn = 0.15;
  return [side * (0.36 + x * Math.cos(turn) + bulge * Math.sin(turn)), y, bulge * Math.cos(turn) - x * Math.sin(turn)];
};

function frameShape(shape) {
  const thin = THIN[shape];
  const parts = [];
  const points = outline(shape);
  for (const side of [-1, 1]) {
    const put = place(side);
    const path = points.map((p) => put(p));
    parts.push(tube(path, (t) => {
      const y = points[Math.round(t * points.length) % points.length][1];
      const top = Math.max(0, y) / 0.2; // plastic frames are thicker at the top
      return thin ? [0.0095, 0.0105] : [0.02 + (shape === "cateye" ? 0.013 : 0.008) * Math.min(1.3, top), 0.019];
    }, { closed: true, square: thin ? 2 : 3.6, sides: thin ? 10 : 18 }));
    // the arm: a corner piece, a straight bar, then the curve behind the ear
    const h = HINGE[shape];
    const edge = points.reduce((a, b) => (b[0] - Math.abs(b[1] - h) * 1.5 > a[0] - Math.abs(a[1] - h) * 1.5 ? b : a));
    const s = put(edge);
    const arm = [];
    const key = [s, [side * 0.675, h + 0.004, s[2] - 0.03], [side * 0.695, h, s[2] - 0.14], [side * 0.725, h * 0.8 + 0.01, -0.6], [side * 0.735, h * 0.5 + 0.02, -1.05]];
    for (let i = 0; i < key.length - 1; i++) {
      const q = [key[Math.max(0, i - 1)], key[i], key[i + 1], key[Math.min(key.length - 1, i + 2)]];
      for (let k = 0; k < 8; k++) {
        const t = k / 8;
        arm.push([0, 1, 2].map((c) => 0.5 * (2 * q[1][c] + (q[2][c] - q[0][c]) * t + (2 * q[0][c] - 5 * q[1][c] + 4 * q[2][c] - q[3][c]) * t * t + (3 * q[1][c] - q[0][c] - 3 * q[2][c] + q[3][c]) * t ** 3)));
      }
    }
    parts.push(tube(arm, (t) => (thin ? [0.0115, 0.0095] : [mix(0.03, 0.019, Math.min(1, t * 1.6)), 0.013]), { square: thin ? 2 : 3.4, face: [side, 0, 0.001], sides: 12 }));
    if (thin) {
      // nose pads on thin arms
      const pad = [side * 0.105, -0.085, -0.055];
      parts.push(ellipsoid(pad, [0.013, 0.034, 0.02], 12, 8));
      parts.push(tube([put([-0.235, -0.04]), [side * 0.115, -0.05, -0.03], pad], () => [0.0045, 0.0045], { sides: 6 }));
    }
  }
  const bar = (y, lift, half, w, d) => {
    const a = place(1)([-0.36 + half, y]);
    const path = Array.from({ length: 17 }, (_, i) => {
      const x = (i / 8 - 1) * a[0];
      const c = 1 - (x / a[0]) ** 2;
      return [x, y + lift * c, a[2] + 0.02 * c];
    });
    parts.push(tube(path, () => [w, d], { square: thin ? 2 : 3.2, sides: 12 }));
  };
  if (shape === "aviator") {
    bar(0.165, 0.012, 0.125, 0.0095, 0.0095);
    bar(0.045, 0.045, 0.112, 0.0095, 0.0095);
  } else if (shape === "round") bar(0.035, 0.06, 0.128, 0.0095, 0.0095);
  else bar(shape === "square" ? 0.085 : 0.035, 0.035, 0.132, 0.03, 0.019);
  return merge(...parts);
}

function lensShape(shape) {
  const points = outline(shape);
  const n = points.length;
  const side = (s) => surface(n, 8, (u, v) => {
    const f = (((u % 1) + 1) % 1) * n;
    const [a, b] = [points[Math.floor(f) % n], points[(Math.floor(f) + 1) % n]];
    return place(s)([mix(a[0], b[0], f % 1) * v * 0.985, mix(a[1], b[1], f % 1) * v * 0.985]);
  }, { out: () => [0, 0, 1] });
  const both = merge(side(-1), side(1));
  for (let i = 0; i < both.data.length; i += 8) {
    // position on the lens, for the tint and the reflections
    both.data[i + 6] = both.data[i] - 0.36 * Math.sign(both.data[i]);
    both.data[i + 7] = both.data[i + 1];
  }
  return both;
}

const shadowPaths = {};
function lensShadow(shape) {
  return (shadowPaths[shape] ??= (() => {
    const p = new Path2D();
    outline(shape).forEach(([x, y], i) => (i ? p.lineTo(x, -y) : p.moveTo(x, -y)));
    p.closePath();
    return p;
  })());
}

export function glasses(ctx, head, shape, o) {
  const k = o.size * 1.08;
  const thin = THIN[shape];
  // soft shadow on the skin
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  ctx.filter = `blur(${Math.max(1, head.e * 0.035).toFixed(1)}px)`;
  ctx.fillStyle = "rgba(70,38,28,.42)";
  ctx.beginPath();
  for (const side of [-1, 1]) {
    head.plane(ctx, side * 0.36 * k + 0.02, o.height - 0.055, 0.1, -side * 0.15);
    ctx.scale(side * k, k);
    ctx.fill(lensShadow(shape));
  }
  ctx.restore();

  const at = { offset: [0, o.height, 0.2], scale: k };
  const s = scene();
  s.begin(ctx.canvas.width, ctx.canvas.height);
  s.objects(head, [
    { ...at, shape: [`frame ${shape}`, () => frameShape(shape)], color: o.frame, metal: thin ? 1 : 0, rough: thin ? 0.16 : 0.1 },
    { ...at, shape: [`lens ${shape}`, () => lensShape(shape)], kind: "glass", color: o.lens, opacity: o.opacity },
  ], 9, Math.max(-0.95, -0.2 - 1.15 * Math.abs(head.F[0])));
  s.end(ctx);
}

// ------------------------------------------------------------------ crown and hats
const METALS = { gold: [245, 190, 78], silver: [214, 219, 228], rose: [236, 164, 140] };
const GEMS = { ruby: [214, 20, 52], sapphire: [30, 82, 220], emerald: [8, 150, 88] };
const TAU = Math.PI * 2;
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const outward = (p) => [p[0], 0.15, p[2]];

const SPIKES = 8;
const crownR = 0.76;
const round = (a, y, r, depth = 1.2) => [r * Math.cos(a), y, r * depth * Math.sin(a)];
/** Height of the crown at angle a: long points, with a small one between them. Points sit at the front center. */
const crownTop = (a) => {
  const t = Math.abs(((((a / TAU) * SPIKES) % 1) + 1) % 1 - 0.5) * 2; // 1 on a long point
  return 0.27 + 0.36 * t ** 1.9 + 0.1 * Math.max(0, 1 - t * 4) ** 1.4;
};
const crownWall = () => {
  const lean = (y) => crownR * (1 + 0.12 * (y / 0.6) ** 2);
  const wall = surface(256, 14, (u, v) => {
    const y = mix(0.02, crownTop(u * TAU), v);
    return round(u * TAU, y, lean(y));
  }, { out: outward });
  const edge = Array.from({ length: 320 }, (_, i) => round((i / 320) * TAU, crownTop((i / 320) * TAU), lean(crownTop((i / 320) * TAU))));
  const hoop = (y, r, w) => tube(Array.from({ length: 96 }, (_, i) => round((i / 96) * TAU, y, crownR + r)), () => [w, w], { closed: true, face: [0, 1, 0], sides: 10 });
  const beads = Array.from({ length: 72 }, (_, i) => ellipsoid(round((i / 72) * TAU, 0.205, crownR + 0.014), [0.0135, 0.0135, 0.0135], 8, 6));
  const settings = Array.from({ length: SPIKES }, (_, i) => gemRing((i / SPIKES) * TAU, 0.115, 0.047)).concat(
    Array.from({ length: SPIKES }, (_, i) => gemRing(((i + 0.5) / SPIKES) * TAU, 0.115, 0.03)));
  return merge(wall, tube(edge, () => [0.011, 0.011], { closed: true, face: [0.001, 0, 1], sides: 8 }), hoop(0.02, 0.012, 0.022), hoop(0.045, 0.008, 0.012), hoop(0.18, 0.008, 0.012), ...beads, ...settings);
};
function gemRing(a, y, r) {
  const c = round(a, y, crownR + 0.008);
  const n = [Math.cos(a), 0, Math.sin(a)];
  const t = [-Math.sin(a), 0, Math.cos(a)];
  return tube(Array.from({ length: 20 }, (_, i) => {
    const [p, q] = [r * Math.cos((i / 20) * TAU), r * Math.sin((i / 20) * TAU)];
    return [c[0] + t[0] * p, c[1] + q, c[2] + t[2] * p];
  }), () => [0.007, 0.012], { closed: true, face: n, sides: 8 });
}
const crownGems = () => merge(...Array.from({ length: SPIKES }, (_, i) => ellipsoid(round((i / SPIKES) * TAU, 0.115, crownR + 0.008), [0.04, 0.044, 0.04], 9, 6)));
const crownPearls = () => merge(
  ...Array.from({ length: SPIKES }, (_, i) => ellipsoid(round((i / SPIKES) * TAU, crownTop((i / SPIKES) * TAU) + 0.03, crownR * 1.135), [0.042, 0.042, 0.042], 20, 14)),
  ...Array.from({ length: SPIKES }, (_, i) => ellipsoid(round(((i + 0.5) / SPIKES) * TAU, 0.115, crownR + 0.01), [0.026, 0.026, 0.026], 14, 10)),
  ...Array.from({ length: SPIKES }, (_, i) => ellipsoid(round(((i + 0.5) / SPIKES) * TAU, crownTop(((i + 0.5) / SPIKES) * TAU) + 0.018, crownR * 1.05), [0.022, 0.022, 0.022], 14, 10)),
);

/** Shadow of a hat or crown on the forehead, only on the face */
function forehead(ctx, head, y, wide, strength) {
  ctx.save();
  ctx.beginPath();
  curve(ctx, OVAL.map((i) => head.p(i)));
  ctx.clip();
  ctx.globalCompositeOperation = "multiply";
  ctx.filter = `blur(${(head.e * 0.075).toFixed(1)}px)`;
  ctx.fillStyle = `rgba(74,44,34,${strength})`;
  const [a, b] = [head.at(-wide, y, -0.1), head.at(wide, y, -0.1)];
  const m = head.at(0, y - 0.1, 0.1);
  const up = head.at(0, y + 0.6, -0.1);
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.quadraticCurveTo(m[0], m[1], b[0], b[1]);
  ctx.lineTo(up[0] + (b[0] - m[0]), up[1] + (b[1] - m[1]));
  ctx.lineTo(up[0] + (a[0] - m[0]), up[1] + (a[1] - m[1]));
  ctx.fill();
  ctx.restore();
}
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

export function crown(ctx, head, o) {
  const at = { offset: [0, 0.74 + o.height, -0.84], scale: o.size };
  forehead(ctx, head, 0.7 + o.height, 0.7, 0.4);
  const s = scene();
  s.begin(ctx.canvas.width, ctx.canvas.height);
  s.objects(head, [
    { ...at, shape: ["crown", crownWall], color: METALS[o.metal], metal: 1, rough: 0.2, inside: 0.5 },
    { ...at, shape: ["crown gems", crownGems], kind: "gem", color: GEMS[o.gem] },
    { ...at, shape: ["crown pearls", crownPearls], color: [238, 228, 214], rough: 0.2 },
  ]);
  s.end(ctx);
}

// Fedora. Sizes are for a head of radius 0.83
const FR = 0.83;
const DEPTH = 1.16;
const fedoraBody = () => surface(160, 60, (u, v) => {
  const a = u * TAU;
  // side of the hat, a round shoulder, then the top
  const wall = Math.min(1, v / 0.55);
  const top = Math.max(0, (v - 0.55) / 0.45);
  const turn = top * Math.PI * 0.5;
  let r = top ? mix(0.885, 0, Math.sin(turn) ** 1.6 * 0.0 + top ** 1.35) : mix(1, 0.885, wall ** 1.3);
  let y = top ? 0.56 + 0.13 * Math.sin(Math.min(1, top * 2.4) * Math.PI * 0.5) : 0.56 * wall;
  let x = r * Math.cos(a);
  let z = r * Math.sin(a);
  // crease along the top, and a pinch on both sides of the front
  const crease = Math.exp(-((x / 0.2) ** 2)) * smooth(0.78, 0.45, Math.abs(z + 0.02));
  y -= 0.17 * crease * smooth(0.05, 0.5, top);
  const high = smooth(0.22, 0.6, y + 0.17 * crease);
  const pinch = high * Math.exp(-(((z - 0.55) / 0.3) ** 2)) * smooth(0.08, 0.4, Math.abs(x));
  x *= 1 - 0.27 * pinch;
  y += 0.05 * high * smooth(0.1, 0.9, z); // a little higher at the front
  return [x * FR, y, z * FR * DEPTH];
}, { out: (p, u, v) => (v > 0.56 ? [0, 1, 0] : [p[0], 0, p[2]]), tex: [2, 1] });
const fedoraBrim = () => surface(160, 40, (u, v) => {
  const a = u * TAU;
  // the top of the brim, its round edge, then the bottom
  const width = 1.6;
  const q = v < 0.45 ? v / 0.45 : v > 0.55 ? (1 - v) / 0.45 : 1;
  const edge = (v - 0.5) / 0.05;
  const r = mix(0.97, width, q) + (Math.abs(edge) < 1 ? 0.012 * Math.cos(edge * Math.PI * 0.5) : 0);
  const t = Math.max(0, (r - 1) / 0.6);
  const curl = 0.2 * Math.abs(Math.cos(a)) ** 2.4 * t ** 1.5 + 0.05 * Math.max(0, -Math.sin(a)) * t - 0.1 * Math.max(0, Math.sin(a)) ** 2 * t ** 1.3;
  const thick = 0.011 * (Math.abs(edge) < 1 ? -Math.sin(edge * Math.PI * 0.5) : v < 0.5 ? 1 : -1);
  return [r * FR * Math.cos(a), curl + thick, r * FR * 1.12 * Math.sin(a) * mix(1, 0.95, t)];
}, { out: (p, u, v) => (v < 0.5 ? [0, 1, 0] : [0, -1, 0]), tex: [2, 1] });
const fedoraRibbon = () => {
  const strip = (from, to, y0, y1, puff) => surface(120, 10, (u, v) => {
    const a = mix(from, to, u) * TAU;
    const w = mix(y0, y1, v);
    const r = mix(1, 0.885, Math.min(1, Math.max(0, w / 0.56)) ** 1.3) + 0.013 + puff * Math.sin(Math.min(1, Math.max(0, v)) * Math.PI) ** 0.5;
    return [r * FR * Math.cos(a), w, r * FR * DEPTH * Math.sin(a)];
  }, { out: outward, tex: [(to - from) * 190, 1] });
  return merge(strip(0, 1, 0.006, 0.17, 0.004), strip(0.415, 0.475, 0.012, 0.164, 0.03), strip(0.437, 0.453, 0.008, 0.168, 0.046));
};

const beanieTop = () => surface(192, 40, (u, v) => {
  const a = u * TAU;
  const b = v * Math.PI * 0.5;
  const rib = 1 + 0.016 * Math.cos(a * 26) * Math.cos(b) ** 0.6;
  const r = 1.01 * Math.cos(b) ** 0.82 * rib;
  return [r * FR * Math.cos(a), 0.2 + 0.83 * Math.sin(b) ** 1.08, r * FR * 1.19 * Math.sin(a) - 0.06 * Math.sin(b)];
}, { out: (p) => [p[0], (p[1] - 0.2) * 1.2 + 0.01, p[2]], tex: [52, 19] });
const beanieCuff = () => surface(192, 30, (u, v) => {
  const a = u * TAU;
  // a thick fold: rounded at the bottom and at the top
  const t = v * Math.PI;
  const rib = 1 + 0.02 * Math.cos(a * 26) * Math.sin(t) ** 0.5;
  const r = (0.99 + 0.085 * Math.sin(t) ** 0.45) * rib;
  return [r * FR * Math.cos(a), 0.15 - 0.17 * Math.cos(t) * (0.9 + 0.1 * Math.sin(t)), r * FR * 1.19 * Math.sin(a)];
}, { out: outward, tex: [52, 8] });

export function hat(ctx, head, kind, o) {
  const y = 0.5 + o.height;
  const at = { offset: [0, y, -0.86], scale: o.size };
  forehead(ctx, head, y - (kind === "fedora" ? 0.16 : 0.08), 0.8, kind === "fedora" ? 0.62 : 0.45);
  const s = scene();
  s.begin(ctx.canvas.width, ctx.canvas.height);
  s.objects(head, kind === "beanie" ? [
    { ...at, shape: ["beanie", beanieTop], kind: "knit", color: o.color, rough: 0.95, inside: 0.3 },
    { ...at, shape: ["beanie cuff", beanieCuff], kind: "knit", color: o.band, rough: 0.95, inside: 0.3 },
  ] : [
    { ...at, shape: ["fedora", fedoraBody], kind: "felt", color: o.color, rough: 0.9 },
    { ...at, shape: ["fedora brim", fedoraBrim], kind: "felt", color: o.color, rough: 0.9 },
    { ...at, shape: ["fedora ribbon", fedoraRibbon], kind: "ribbon", color: o.band, rough: 0.42 },
  ], y + 0.02);
  s.end(ctx);
}

// ------------------------------------------------------------------ facial hair
const bez = (p, t) => {
  const u = 1 - t;
  const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [0, 1].map((i) => a * p[0][i] + b * p[1][i] + c * p[2][i] + d * p[3][i]);
};

/** Draw hair with the 3D renderer. draw(scene) */
function hair(ctx, draw) {
  const s = scene();
  s.begin(ctx.canvas.width, ctx.canvas.height);
  draw(s);
  s.end(ctx);
}

export function mustache(ctx, head, o) {
  const e = head.e;
  const { R, U } = head;
  const move = (p, x, y) => [p[0] + e * (x * R[0] + y * U[0]), p[1] + e * (x * R[1] + y * U[1])];
  const between = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
  const start = between(head.p(2), head.p(0), 0.5);
  const handle = o.style === "Handlebar";
  const thick = (handle ? 0.1 : 0.084) * o.size * e;
  const spines = [-1, 1].map((side) => {
    const lip = head.p(side < 0 ? 40 : 270);
    const nose = head.p(side < 0 ? 98 : 327);
    const corner = head.p(side < 0 ? 61 : 291);
    const middle = between(nose, lip, 0.55);
    return [
      start, move(middle, 0, 0.05),
      handle ? move(corner, side * 0.12 * o.size, -0.12 * o.size) : move(between(middle, corner, 0.75), 0, 0.04),
      handle ? move(corner, side * 0.2 * o.size, 0.17 * o.size) : move(corner, side * 0.035 * o.size, -0.05 * o.size),
    ];
  });
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // soft shadow under the hair, in one shape: every blurred drawing is slow
  ctx.filter = `blur(${(e * 0.022).toFixed(1)}px)`;
  ctx.fillStyle = rgba(dark(o.color, 0.6), 0.42);
  ctx.beginPath();
  for (const spine of spines) {
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const [x, y] = bez(spine, t);
      const r = thick * 0.52 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.17 + t * 0.85)), 0.8) + 0.2;
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
  }
  ctx.fill();
  ctx.restore();
  hair(ctx, (s) => spines.forEach((A, i) => s.strands(head, { mode: 1, A, side: i ? 1 : -1, n: 800, color: o.color, width: 0.0075, len: thick, alpha: 0.82, gloss: 0.3 })));
}

// Jaw line, ear to ear, and the upper limit of the beard on the cheeks
const JAW = [93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323];
const CHEEK = [93, 177, 215, 213, 192, 214, 212, 202, 204, 18, 424, 422, 432, 434, 416, 433, 435, 401, 323];

export function beard(ctx, head, o) {
  const e = head.e;
  const { U } = head;
  const outer = JAW.map((i) => head.p(i));
  const inner = CHEEK.map((i) => head.p(i));
  const down = (p, k) => [p[0] - U[0] * e * k, p[1] - U[1] * e * k];
  const chin = (t) => Math.exp(-Math.pow((t - 0.5) / 0.2, 2)); // longer at the chin
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // shadow of the hair on the skin
  ctx.globalCompositeOperation = "multiply";
  ctx.filter = `blur(${(e * 0.07).toFixed(1)}px)`;
  ctx.fillStyle = rgba(dark(o.color, 0.8), 0.6 * o.density);
  ctx.beginPath();
  const last = outer.length - 1;
  const low = outer.map((p, i) => down(p, o.length * (0.05 + 0.4 * chin(i / last))));
  // starts a little below the cheek line, so the upper edge fades
  const high = inner.map((p, i) => [mix(p[0], outer[i][0], 0.28), mix(p[1], outer[i][1], 0.28)]);
  curve(ctx, [...low.slice(1, last), ...high.slice(1, last).reverse()]);
  ctx.fill();
  ctx.restore();
  const n = Math.min(6500, Math.round(e * 45)); // fewer hairs on small faces
  hair(ctx, (s) => s.strands(head, { mode: 0, A: inner, B: outer, n, density: 0.15 + 0.85 * o.density, color: o.color, width: 0.0068, len: o.length, alpha: 0.82, gloss: 0.3 }));
}

// ------------------------------------------------------------------ makeup
const LIPS_OUT = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];
const LIPS_IN = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];
const BROWS = [[70, 63, 105, 66, 107, 55, 65, 52, 53, 46], [300, 293, 334, 296, 336, 285, 295, 282, 283, 276]];
const LIDS = [[133, 173, 157, 158, 159, 160, 161, 246, 33], [362, 398, 384, 385, 386, 387, 388, 466, 263]];

export function lipstick(ctx, head, o) {
  const e = head.e;
  ctx.save();
  const shape = new Path2D();
  curve(shape, LIPS_OUT.map((i) => head.p(i)));
  curve(shape, LIPS_IN.map((i) => head.p(i)));
  ctx.filter = `blur(${(e * 0.012).toFixed(1)}px)`;
  ctx.globalCompositeOperation = "multiply";
  ctx.fillStyle = rgba(shade2hex(o.color, 0.25), o.intensity * 0.8);
  ctx.fill(shape, "evenodd");
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = rgba(o.color, o.intensity * 0.42);
  ctx.fill(shape, "evenodd");
  if (o.gloss > 0) {
    ctx.clip(shape, "evenodd");
    ctx.globalCompositeOperation = "screen";
    ctx.filter = `blur(${(e * 0.022).toFixed(1)}px)`;
    ctx.strokeStyle = `rgba(255,240,235,${0.75 * o.gloss})`;
    ctx.lineCap = "round";
    ctx.lineWidth = e * 0.028;
    const shine = (outer, inner, t) => outer.map((a, i) => {
      const [p, q] = [head.p(a), head.p(inner[i])];
      return [mix(p[0], q[0], t), mix(p[1], q[1], t)];
    });
    ctx.beginPath();
    curve(ctx, shine([405, 314, 17, 84, 181], [402, 317, 14, 87, 178], 0.52), false);
    ctx.stroke();
    ctx.lineWidth = e * 0.014;
    ctx.beginPath();
    curve(ctx, shine([39, 37, 0, 267, 269], [81, 82, 13, 312, 311], 0.45), false);
    ctx.stroke();
  }
  ctx.restore();
}

function shade2hex(hex, k) {
  return "#" + rgb(hex).map((c) => Math.round(c + (255 - c) * k).toString(16).padStart(2, "0")).join("");
}

const dark = (hex, k) => "#" + rgb(hex).map((c) => Math.round(c * k).toString(16).padStart(2, "0")).join("");

export function brows(ctx, head, o) {
  if (o.intensity <= 0) return;
  const e = head.e;
  const guides = BROWS.map((b) => b.map((i) => head.p(i)));
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  ctx.filter = `blur(${(e * 0.024).toFixed(1)}px)`;
  ctx.fillStyle = rgba(o.color, o.intensity * 0.42);
  ctx.beginPath();
  for (const g of guides) curve(ctx, g);
  ctx.fill();
  ctx.restore();
  hair(ctx, (s) => guides.forEach((g, i) => s.strands(head, {
    mode: 2, A: g.slice(0, 5), B: g.slice(5).reverse(), side: i ? 1 : -1, n: 260, color: o.color, width: 0.0065, alpha: 0.7 * o.intensity, gloss: 0.12,
  })));
}

/** Upper eyelashes */
export function lashes(ctx, head, o) {
  if (o.length <= 0) return;
  hair(ctx, (s) => LIDS.forEach((lid, i) => s.strands(head, {
    mode: 3, A: lid.map((k) => head.p(k)), side: i ? 1 : -1, n: 62, color: o.color, width: 0.0085, len: o.length, alpha: 0.88, gloss: 0,
  })));
}

/** Soft color on the eyelid */
export function eyeshadow(ctx, head, o) {
  if (o.intensity <= 0) return;
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  ctx.filter = `blur(${(head.e * 0.035).toFixed(1)}px)`;
  ctx.fillStyle = rgba(o.color, o.intensity);
  ctx.beginPath();
  LIDS.forEach((lid, s) => {
    const pts = lid.map((i) => head.p(i));
    const brow = BROWS[s].slice(5).reverse().map((i) => head.p(i)); // lower edge, from the temple to the nose
    const crease = pts.map((p, i) => {
      const b = along(brow, 1 - i / 8);
      return [mix(p[0], b[0], 0.5), mix(p[1], b[1], 0.5)];
    });
    curve(ctx, [...pts, ...crease.reverse()]);
  });
  ctx.fill();
  ctx.restore();
}

export function eyeliner(ctx, head, o) {
  const e = head.e;
  const { U, R } = head;
  ctx.save();
  ctx.filter = `blur(${Math.max(0.3, e * 0.004).toFixed(1)}px)`;
  ctx.fillStyle = rgba(o.color, o.intensity);
  for (const [s, lid] of LIDS.entries()) {
    const side = s ? 1 : -1;
    const pts = lid.map((i) => head.p(i));
    const corner = pts[8];
    const tip = [0, 1].map((i) => corner[i] + e * o.wing * (side * 0.13 * R[i] + 0.075 * U[i]));
    // thin near the nose, thicker toward the outside
    const upper = pts.map((p, i) => {
      const w = e * o.thickness * 0.045 * (0.25 + 0.75 * (i / 8));
      return [p[0] + U[0] * w, p[1] + U[1] * w];
    });
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    upper.forEach((p) => ctx.lineTo(p[0], p[1]));
    ctx.quadraticCurveTo(mix(upper[8][0], tip[0], 0.6), mix(upper[8][1], tip[1], 0.45), tip[0], tip[1]);
    ctx.quadraticCurveTo(mix(corner[0], tip[0], 0.5), mix(corner[1], tip[1], 0.3), corner[0], corner[1]);
    pts.slice().reverse().forEach((p) => ctx.lineTo(p[0], p[1]));
    ctx.fill();
  }
  ctx.restore();
}

export function blush(ctx, head, o) {
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  for (const side of [-1, 1]) {
    const [a, b] = [head.p(side < 0 ? 50 : 280), head.p(side < 0 ? 205 : 425)];
    const x = mix(a[0], b[0], 0.25);
    const y = mix(a[1], b[1], 0.25);
    const facing = Math.max(0, Math.min(1, 1 + side * head.F[0] * 1.6)); // fades on the far cheek
    ctx.setTransform(head.R[0], head.R[1], -head.U[0], -head.U[1], x, y);
    ctx.rotate(-side * 0.45);
    ctx.scale(1.35, 0.85);
    const r = head.e * 0.27 * o.size;
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, rgba(o.color, o.intensity * 0.62 * facing));
    g.addColorStop(0.5, rgba(o.color, o.intensity * 0.3 * facing));
    g.addColorStop(1, rgba(o.color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ------------------------------------------------------------------ hearts
export function heart(ctx, x, y, size, color, angle = 0, alpha = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(size, size);
  ctx.globalAlpha = alpha;
  const g = ctx.createRadialGradient(-0.35, -0.45, 0.05, 0, 0, 1.25);
  g.addColorStop(0, shade(color, 0.65));
  g.addColorStop(0.45, color);
  g.addColorStop(1, shade(color, -0.35));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, 0.85);
  ctx.bezierCurveTo(-1.3, 0, -0.95, -0.95, -0.42, -0.8);
  ctx.bezierCurveTo(-0.15, -0.75, 0, -0.5, 0, -0.38);
  ctx.bezierCurveTo(0, -0.5, 0.15, -0.75, 0.42, -0.8);
  ctx.bezierCurveTo(0.95, -0.95, 1.3, 0, 0, 0.85);
  ctx.fill();
  ctx.restore();
}
