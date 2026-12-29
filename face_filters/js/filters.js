// The catalogue: every filter, its adjustments and how it is applied.
// To add a filter, add an entry here. The interface builds itself from this list.
import * as A from "./accessories.js";

// kinds of adjustment
const pct = (key, label, def, max = 100) => ({ key, label, type: "range", min: 0, max, step: 1, def, unit: "%" });
const range = (key, label, min, max, step, def, unit = "") => ({ key, label, type: "range", min, max, step, def, unit });
const color = (key, label, def, swatches) => ({ key, label, type: "color", def, swatches });
const choice = (key, label, def, options) => ({ key, label, type: "choice", def, options });

const SIZE = range("size", "Size", 70, 140, 1, 100, "%");
const HEIGHT = range("height", "Position", -40, 40, 1, 0);
const HAIR = ["#17120f", "#3a2417", "#6b4327", "#a8763e", "#8d8a86", "#e3ded6"];
const LIPS = ["#b3122e", "#d6455d", "#8c2036", "#c96a5b", "#e0708f", "#5e1a3a"];
const FRAMES = ["#c9a24a", "#c3c7ce", "#141416", "#5a3520", "#e9e4da", "#a3222f"];
const LENSES = ["#0d0f12", "#3b2414", "#1d3b2f", "#1e3a68", "#c98a2b", "#b1476a"];

const glasses = (id, name, shape, frame, lens, opacity) => ({
  id, name,
  params: [SIZE, HEIGHT, color("frame", "Frame", frame, FRAMES), color("lens", "Lenses", lens, LENSES), pct("opacity", "Lens tint", opacity)],
  accessory: (ctx, head, p) =>
    A.glasses(ctx, head, shape, { size: p.size / 100, height: p.height / 200, frame: p.frame, lens: p.lens, opacity: p.opacity / 100 }),
});
const hatBox = (p) => ({ ...p, size: p.size / 100, height: p.height / 160 });

// ------------------------------------------------------------------ warps (areas in pixels)
const ring = (head, i, r, more) => {
  const [x, y] = head.p(i);
  return { x, y, rx: head.e * r, ry: head.e * r, ...more };
};
const eyes = (head, r, zoom) => [[33, 133], [263, 362]].map(([a, b]) => {
  const [p, q] = [head.p(a), head.p(b)];
  return { x: (p[0] + q[0]) / 2, y: (p[1] + q[1]) / 2, rx: head.e * r, ry: head.e * r, zoom };
});
/** Push the jaw toward the middle of the face */
const jaw = (head, k) => [[172, 397], [150, 379], [132, 361]].flatMap(([l, r], i) => {
  const push = head.e * k * [0.2, 0.15, 0.13][i];
  return [ring(head, l, 0.62, { dx: push * head.R[0], dy: push * head.R[1] }), ring(head, r, 0.62, { dx: -push * head.R[0], dy: -push * head.R[1] })];
});

// ------------------------------------------------------------------ backgrounds
/** Draw an image so it covers the canvas */
function cover(ctx, img, w, h) {
  const iw = img.videoWidth || img.naturalWidth || img.width;
  const ih = img.videoHeight || img.naturalHeight || img.height;
  const k = Math.max(w / iw, h / ih);
  ctx.drawImage(img, (w - iw * k) / 2, (h - ih * k) / 2, iw * k, ih * k);
}

export const CATEGORIES = [
  {
    id: "face", name: "Face",
    filters: [
      glasses("aviator", "Aviator", "aviator", "#c9a24a", "#3b2414", 72),
      glasses("round", "Round", "round", "#c3c7ce", "#1e3a68", 45),
      glasses("classic", "Classic", "square", "#141416", "#0d0f12", 88),
      glasses("cateye", "Cat eye", "cateye", "#a3222f", "#0d0f12", 78),
      {
        id: "crown", name: "Crown",
        params: [SIZE, HEIGHT, choice("metal", "Metal", "gold", [["gold", "Gold"], ["silver", "Silver"], ["rose", "Rose"]]),
          choice("gem", "Stones", "ruby", [["ruby", "Ruby"], ["sapphire", "Sapphire"], ["emerald", "Emerald"]])],
        accessory: (ctx, head, p) => A.crown(ctx, head, hatBox(p)),
      },
      {
        id: "fedora", name: "Fedora",
        params: [SIZE, HEIGHT, color("color", "Felt", "#3a3029", ["#3a3029", "#17171a", "#8a6a48", "#c9b79c", "#24324a", "#5c1f28"]),
          color("band", "Ribbon", "#121214", ["#121214", "#5c1f28", "#c9a24a", "#e9e4da", "#24324a", "#2c4a38"])],
        accessory: (ctx, head, p) => A.hat(ctx, head, "fedora", hatBox(p)),
      },
      {
        id: "beanie", name: "Beanie",
        params: [SIZE, HEIGHT, color("color", "Wool", "#c98a2b", ["#c98a2b", "#1c1d21", "#8f2433", "#2c4a38", "#24324a", "#d9d4ca"]),
          color("band", "Cuff", "#b87a20", ["#b87a20", "#2a2b30", "#751b28", "#213a2b", "#1a263a", "#c4beb2"])],
        accessory: (ctx, head, p) => A.hat(ctx, head, "beanie", hatBox(p)),
      },
      {
        id: "mustache", name: "Mustache",
        params: [choice("style", "Style", "Handlebar", [["Handlebar", "Handlebar"], ["Natural", "Natural"]]), SIZE, color("color", "Hair", "#3a2417", HAIR)],
        accessory: (ctx, head, p) => A.mustache(ctx, head, { ...p, size: p.size / 100 }),
      },
      {
        id: "beard", name: "Beard",
        params: [range("length", "Length", 0, 100, 1, 35, "%"), pct("density", "Density", 80), color("color", "Hair", "#3a2417", HAIR)],
        accessory: (ctx, head, p) => {
          const o = { ...p, length: p.length / 100, density: p.density / 100 };
          A.beard(ctx, head, o);
          A.mustache(ctx, head, { color: p.color, style: "Natural", size: 0.95 });
        },
      },
    ],
  },
  {
    id: "makeup", name: "Makeup",
    filters: [
      {
        id: "look", name: "Full look",
        params: [color("lips", "Lips", "#b3122e", LIPS), pct("lipsAmount", "Lipstick", 65), pct("liner", "Eyeliner", 50), pct("lashes", "Eyelashes", 60),
          color("shadow", "Eyeshadow", "#a8705a", ["#a8705a", "#7d4a52", "#8a7f8f", "#5d6f63", "#b8860b", "#4a4550"]), pct("shadowAmount", "Eyeshadow strength", 40),
          pct("blush", "Blush", 45), pct("brows", "Eyebrows", 40), pct("smooth", "Smooth skin", 45)],
        smooth: (p) => p.smooth / 100,
        makeup: (ctx, head, p) => {
          A.blush(ctx, head, { color: "#d9667a", intensity: p.blush / 100, size: 1 });
          A.brows(ctx, head, { color: "#33211a", intensity: p.brows / 100 });
          A.eyeshadow(ctx, head, { color: p.shadow, intensity: p.shadowAmount / 100 });
          A.eyeliner(ctx, head, { color: "#120d0e", intensity: Math.min(1, p.liner / 60), thickness: 0.4 + p.liner / 90, wing: p.liner / 80 });
          A.lashes(ctx, head, { color: "#0d0a0b", length: p.lashes / 60 });
          A.lipstick(ctx, head, { color: p.lips, intensity: p.lipsAmount / 100, gloss: 0.5 });
        },
      },
      {
        id: "lipstick", name: "Lipstick",
        params: [color("color", "Color", "#b3122e", LIPS), pct("intensity", "Intensity", 70), pct("gloss", "Gloss", 45)],
        makeup: (ctx, head, p) => A.lipstick(ctx, head, { color: p.color, intensity: p.intensity / 100, gloss: p.gloss / 100 }),
      },
      {
        id: "eyeliner", name: "Eyeliner",
        params: [color("color", "Color", "#120d0e", ["#120d0e", "#3a2417", "#1e3a68", "#1d5a45", "#5e1a3a", "#c9a24a"]), pct("intensity", "Intensity", 90),
          range("thickness", "Thickness", 20, 200, 1, 100, "%"), range("wing", "Wing", 0, 200, 1, 100, "%"), pct("lashes", "Eyelashes", 60)],
        makeup: (ctx, head, p) => {
          A.eyeliner(ctx, head, { color: p.color, intensity: p.intensity / 100, thickness: p.thickness / 100, wing: p.wing / 100 });
          A.lashes(ctx, head, { color: "#0d0a0b", length: p.lashes / 60 });
        },
      },
      {
        id: "brows", name: "Eyebrows",
        params: [color("color", "Color", "#33211a", ["#17120f", "#33211a", "#5a3a25", "#8a6440", "#7a3a22", "#8d8a86"]), pct("intensity", "Intensity", 65)],
        makeup: (ctx, head, p) => A.brows(ctx, head, { color: p.color, intensity: p.intensity / 100 }),
      },
      {
        id: "blush", name: "Blush",
        params: [color("color", "Color", "#d9667a", ["#d9667a", "#e08a6e", "#c44d5e", "#e59aa8", "#b5653f", "#a8405f"]), pct("intensity", "Intensity", 60), range("size", "Size", 60, 160, 1, 100, "%")],
        makeup: (ctx, head, p) => A.blush(ctx, head, { color: p.color, intensity: p.intensity / 100, size: p.size / 100 }),
      },
    ],
  },
  {
    id: "fun", name: "Fun",
    filters: [
      {
        id: "bigeyes", name: "Big eyes",
        params: [pct("strength", "Strength", 45), range("area", "Area", 60, 150, 1, 100, "%")],
        warp: (head, p) => eyes(head, 0.44 * (p.area / 100), p.strength / 170),
      },
      {
        id: "doll", name: "Doll",
        params: [pct("eyes", "Eyes", 45), pct("jaw", "Slim jaw", 60)],
        warp: (head, p) => [...jaw(head, p.jaw / 100), ...eyes(head, 0.42, p.eyes / 180)],
      },
      {
        id: "bigmouth", name: "Big mouth",
        params: [pct("strength", "Strength", 60)],
        warp: (head, p) => {
          const [a, b] = [head.p(13), head.p(14)];
          return [{ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, rx: head.e * 0.85, ry: head.e * 0.72, zoom: p.strength / 145 }];
        },
      },
      {
        id: "tiny", name: "Tiny face",
        params: [pct("strength", "Strength", 55)],
        warp: (head, p) => [ring(head, 4, 1.05, { zoom: -p.strength / 90 })],
      },
      {
        id: "bulb", name: "Big brain",
        params: [pct("strength", "Strength", 60)],
        warp: (head, p) => {
          const [x, y] = head.at(0, 0.75, 0);
          return [{ x, y, rx: head.e * 1.35, ry: head.e * 1.0, zoom: p.strength / 170 }, ...jaw(head, p.strength / 110)];
        },
      },
      {
        id: "hearts", name: "Hearts", hint: "Smile to send hearts",
        params: [pct("amount", "Amount", 55), range("size", "Size", 50, 180, 1, 100, "%"), color("color", "Color", "#e8274b", ["#e8274b", "#f26d8f", "#f5c84b", "#7c4dd8", "#f1ebe0", "#2f6fe0"]),
          pct("smile", "Smile needed", 45)],
        particles: true,
      },
    ],
  },
  {
    id: "color", name: "Color",
    filters: [
      {
        id: "mono", name: "Mono",
        params: [pct("intensity", "Intensity", 100), range("contrast", "Contrast", 60, 180, 1, 118, "%"), pct("grain", "Grain", 18)],
        grade: (p) => ({ intensity: p.intensity / 100, saturation: 0, contrast: p.contrast / 100, grain: p.grain / 100, vignette: 0.25 }),
      },
      {
        id: "vintage", name: "Vintage",
        params: [pct("intensity", "Intensity", 90), pct("fade", "Fade", 60), pct("grain", "Grain", 30), pct("vignette", "Vignette", 45)],
        grade: (p) => ({ intensity: p.intensity / 100, sepia: 0.45, saturation: 0.85, temperature: 0.35, fade: p.fade / 100, grain: p.grain / 100, vignette: p.vignette / 100 }),
      },
      {
        id: "warm", name: "Warm",
        params: [pct("intensity", "Intensity", 70), range("contrast", "Contrast", 70, 150, 1, 106, "%"), range("saturation", "Saturation", 0, 200, 1, 112, "%")],
        grade: (p) => ({ intensity: 1, temperature: p.intensity / 100, contrast: p.contrast / 100, saturation: p.saturation / 100 }),
      },
      {
        id: "cool", name: "Cool",
        params: [pct("intensity", "Intensity", 65), range("contrast", "Contrast", 70, 150, 1, 108, "%"), range("saturation", "Saturation", 0, 200, 1, 95, "%")],
        grade: (p) => ({ intensity: 1, temperature: -p.intensity / 100, contrast: p.contrast / 100, saturation: p.saturation / 100 }),
      },
      {
        id: "cinema", name: "Cinema",
        params: [pct("intensity", "Intensity", 85), range("contrast", "Contrast", 70, 160, 1, 114, "%"), pct("vignette", "Vignette", 40)],
        grade: (p) => ({ intensity: p.intensity / 100, split: 1, contrast: p.contrast / 100, vignette: p.vignette / 100, saturation: 0.95 }),
      },
      {
        id: "canny", name: "Canny",
        params: [choice("look", "Look", "0", [["0", "Dark"], ["1", "Paper"], ["2", "Neon"]]), range("low", "Low threshold", 0, 255, 1, 50), range("high", "High threshold", 0, 255, 1, 120),
          range("sigma", "Gaussian blur", 0.4, 3, 0.1, 1.4), color("tint", "Neon color", "#f5c84b", ["#f5c84b", "#4be0c3", "#ff5c8a", "#5aa2ff", "#ffffff", "#b6ff5c"])],
        canny: (p) => ({ low: p.low, high: p.high, sigma: p.sigma, intensity: 1, look: Number(p.look), tint: A.rgb(p.tint).map((c) => c / 255) }),
      },
    ],
  },
  {
    id: "background", name: "Background",
    filters: [
      {
        id: "blur", name: "Blur",
        params: [range("amount", "Blur", 2, 40, 1, 16, "px"), range("dim", "Darken", 0, 80, 1, 0, "%")],
        background: (ctx, frame, w, h, p) => {
          // blurred at a quarter of the size: much faster and looks the same
          const k = w / 1280;
          ctx.filter = `blur(${Math.max(1, p.amount * k)}px)`;
          const m = p.amount * 2 * k;
          ctx.drawImage(frame, -m, -m, w + 2 * m, h + 2 * m);
          ctx.filter = "none";
          ctx.fillStyle = `rgba(0,0,0,${p.dim / 100})`;
          ctx.fillRect(0, 0, w, h);
        },
      },
      {
        id: "studio", name: "Studio",
        params: [color("color", "Backdrop", "#5b6270", ["#5b6270", "#2a2b2f", "#a4573d", "#27463c", "#d8d2c6", "#3c3560"]), pct("light", "Light", 55)],
        background: (ctx, frame, w, h, p) => {
          const c = A.rgb(p.color);
          ctx.fillStyle = `rgb(${c.map((v) => (v * 0.35) | 0)})`;
          ctx.fillRect(0, 0, w, h);
          const g = ctx.createRadialGradient(w * 0.5, h * 0.42, 0, w * 0.5, h * 0.42, Math.max(w, h) * 0.62);
          const lit = c.map((v) => Math.min(255, v + (255 - v) * (p.light / 100) * 0.6) | 0);
          g.addColorStop(0, `rgb(${lit})`);
          g.addColorStop(0.55, `rgba(${c},.75)`);
          g.addColorStop(1, `rgba(${c},0)`);
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
        },
      },
      {
        id: "solid", name: "Color",
        params: [color("color", "Color", "#f5c84b", ["#f5c84b", "#f3f0ea", "#101012", "#2f6fe0", "#1f8a5f", "#d9486a"])],
        background: (ctx, frame, w, h, p) => {
          ctx.fillStyle = p.color;
          ctx.fillRect(0, 0, w, h);
        },
      },
      {
        id: "image", name: "My image",
        params: [{ key: "file", label: "Image", type: "file" }, range("blur", "Blur", 0, 30, 1, 0, "px"), range("dim", "Darken", 0, 80, 1, 0, "%")],
        background: (ctx, frame, w, h, p, assets) => {
          const img = assets.background;
          if (!img) {
            ctx.fillStyle = "#1b1b1e";
            ctx.fillRect(0, 0, w, h);
            return;
          }
          if (p.blur) ctx.filter = `blur(${(p.blur * w) / 1280}px)`;
          cover(ctx, img, w, h);
          ctx.filter = "none";
          ctx.fillStyle = `rgba(0,0,0,${p.dim / 100})`;
          ctx.fillRect(0, 0, w, h);
        },
      },
    ],
  },
];

export const FILTERS = Object.fromEntries(CATEGORIES.flatMap((c) => c.filters.map((f) => [f.id, { ...f, category: c.id }])));
export const defaults = (id) => Object.fromEntries((FILTERS[id]?.params ?? []).filter((p) => p.type !== "file").map((p) => [p.key, p.def]));
