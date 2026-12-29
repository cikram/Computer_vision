// Turns one camera frame + the chosen filters into one finished picture.
// Order: background, makeup, face warp, accessories, color.
import { GLFx } from "./gl.js";
import { Head } from "./head3d.js";
import { FILTERS } from "./filters.js";
import { heart } from "./accessories.js";
import { scene } from "./scene3d.js";

const make = () => {
  const c = document.createElement("canvas");
  return { c, ctx: c.getContext("2d") };
};

/** Hearts that rise when someone smiles. Positions are in frame pixels. */
class Hearts {
  constructor() {
    this.list = [];
    this.debt = 0;
    this.last = performance.now();
  }
  update(faces, p, W, H) {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    if (dt < 0.004) return;
    this.last = now;
    for (const f of faces) {
      if (f.smile * 100 < p.smile) continue;
      this.debt += dt * p.amount * 0.32;
      const e = Math.hypot((f.lm[789] - f.lm[99]) * W, (f.lm[790] - f.lm[100]) * H);
      while (this.debt > 1 && this.list.length < 90) {
        this.debt--;
        const side = Math.random() < 0.5 ? 50 : 280;
        this.list.push({
          x: f.lm[side * 3] * W + (Math.random() - 0.5) * e, y: f.lm[side * 3 + 1] * H + (Math.random() - 0.5) * e * 0.5,
          vx: (side === 50 ? -1 : 1) * e * (0.1 + Math.random() * 0.5), vy: -e * (0.8 + Math.random() * 0.9),
          s: e * (0.07 + Math.random() * 0.11), t: 0, life: 1.5 + Math.random(), w: Math.random() * 6, spin: (Math.random() - 0.5) * 0.8,
        });
      }
    }
    for (const h of this.list) {
      h.t += dt;
      h.x += (h.vx + Math.sin(h.t * 4 + h.w) * h.s * 2) * dt;
      h.y += h.vy * dt;
      h.vx *= 1 - dt;
    }
    this.list = this.list.filter((h) => h.t < h.life);
  }
}

export class Engine {
  constructor() {
    this.gl = new GLFx();
    this.a = make(); // work picture
    this.b = make(); // small copy of the picture, to measure its light
    this.b.c.width = this.b.c.height = 8;
    this.b.ctx = this.b.c.getContext("2d", { willReadFrequently: true });
    this.count = 0;
    this.hearts = new Hearts();
  }

  /**
   * out: 2D context, w x h: its size, frame: source canvas,
   * view: part of the frame to show {x, y, w, h} in pixels,
   * looks: {face, makeup, fun, color, background} filter ids, settings: filter id -> values.
   */
  render(out, w, h, frame, view, faces, looks, settings, { mask, assets = {}, preview = false } = {}) {
    const { a } = this;
    for (const { c } of [a]) {
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
    }
    const ctx = a.ctx;
    const pick = (cat) => FILTERS[looks[cat]];
    const val = (cat) => settings(looks[cat]);
    const k = w / view.w;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(frame, view.x, view.y, view.w, view.h, 0, 0, w, h);

    const { makeup, fun, face, color, background } = Object.fromEntries(
      ["makeup", "fun", "face", "color", "background"].map((c) => [c, pick(c)]),
    );

    const heads = faces.map((f) => {
      const pts = new Float32Array(f.lm.length);
      for (let i = 0; i < pts.length; i += 3) {
        pts[i] = (f.lm[i] * frame.width - view.x) * k;
        pts[i + 1] = (f.lm[i + 1] * frame.height - view.y) * k;
        pts[i + 2] = f.lm[i + 2] * frame.width * k;
      }
      return new Head(pts);
    });
    // far faces first, so the closest accessories end up on top
    heads.sort((p, q) => p.e - q.e);

    if (!preview && face?.accessory && this.count++ % 20 === 0) this.measure(frame);

    if (makeup?.smooth && heads.length) {
      const areas = heads.map((head) => {
        const [x, y] = head.at(0, -0.12, 0);
        const l = Math.hypot(head.U[0], head.U[1]) || 1;
        return { x, y, rx: head.e * 0.86, ry: head.e * 1.12, up: [head.U[0] / l, head.U[1] / l] };
      });
      ctx.drawImage(this.gl.smooth(a.c, w, h, areas, makeup.smooth(val("makeup"))), 0, 0);
    }
    if (makeup?.makeup) for (const head of heads) makeup.makeup(ctx, head, val("makeup"));

    if (background && mask) {
      const person = this.gl.cutout(a.c, w, h, this.wholeHeads(mask, frame, faces), { x: view.x / frame.width, y: view.y / frame.height, w: view.w / frame.width, h: view.h / frame.height });
      ctx.save();
      // the original is copied so the background can be drawn over the same canvas
      background.background(ctx, frame === a.c ? frame : this.crop(frame, view, w, h), w, h, val("background"), assets);
      ctx.restore();
      ctx.drawImage(person, 0, 0);
    }

    if (fun?.warp && heads.length) {
      const warps = heads.flatMap((head) => fun.warp(head, val("fun")));
      ctx.drawImage(this.gl.warp(a.c, w, h, warps), 0, 0);
    }

    if (face?.accessory) for (const head of heads) face.accessory(ctx, head, val("face"));

    if (fun?.particles) {
      const p = val("fun");
      if (preview) {
        for (const head of heads) {
          for (const [x, y, s, r] of [[-0.95, 0.5, 0.2, -0.3], [0.95, 0.35, 0.24, 0.25], [0.7, 0.95, 0.14, 0.1], [-0.7, 1.05, 0.13, -0.1]]) {
            const q = head.at(x, y, 0);
            heart(ctx, q[0], q[1], head.e * s, p.color, r);
          }
        }
      } else {
        this.hearts.update(faces, p, frame.width, frame.height);
        for (const q of this.hearts.list) {
          const t = q.t / q.life;
          const grow = Math.min(1, q.t * 5) * (1 + 0.15 * Math.sin(q.t * 9));
          heart(ctx, (q.x - view.x) * k, (q.y - view.y) * k, q.s * k * grow * (p.size / 100), p.color, Math.sin(q.t * 3 + q.w) * q.spin, 1 - t ** 3);
        }
      }
    }

    let result = a.c;
    if (color?.grade) result = this.gl.grade(a.c, w, h, color.grade(val("color")));
    else if (color?.canny) result = this.gl.canny(a.c, w, h, color.canny(val("color")));
    out.drawImage(result, 0, 0);
    return heads;
  }

  /** The segmentation sometimes misses a scarf or hair that looks like the wall. The head is where the face is, so add it. */
  wholeHeads(mask, frame, faces) {
    const m = (this.m ??= make());
    if (m.c.width !== mask.width || m.c.height !== mask.height) {
      m.c.width = mask.width;
      m.c.height = mask.height;
    }
    const c = m.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, mask.width, mask.height);
    c.drawImage(mask, 0, 0);
    for (const f of faces) {
      const pts = f.lm.map((v, i) => v * (i % 3 === 1 ? frame.height : frame.width));
      const head = new Head(pts);
      const [x, y] = head.at(0, 0.16, -0.55);
      c.setTransform(mask.width / frame.width, 0, 0, mask.height / frame.height, 0, 0);
      c.translate(x, y);
      c.rotate(Math.atan2(head.R[1], head.R[0]));
      c.beginPath();
      c.ellipse(0, 0, head.e * 0.78, head.e * 1.08, 0, 0, Math.PI * 2);
      c.fill();
    }
    return m.c;
  }

  /** Accessories take the brightness and the color of the room */
  measure(frame) {
    this.b.ctx.drawImage(frame, 0, 0, 8, 8);
    const px = this.b.ctx.getImageData(0, 0, 8, 8).data;
    const sum = [0, 0, 0];
    for (let i = 0; i < px.length; i++) if (i % 4 < 3) sum[i % 4] += px[i] / 64 / 255;
    const level = (sum[0] + sum[1] + sum[2]) / 3;
    const power = Math.min(1.08, 0.5 + level * 1.1);
    const s = scene();
    const first = this.count === 1;
    s.light = s.light.map((old, i) => {
      const tint = 1 + (sum[i] / (level + 0.02) - 1) * 0.3;
      return old + (power * Math.min(1.2, Math.max(0.8, tint)) - old) * (first ? 1 : 0.35);
    });
  }

  crop(frame, view, w, h) {
    // a small copy is enough: backgrounds are blurred
    const s = (this.s ??= make());
    const sw = Math.max(1, Math.round(w / 4));
    const sh = Math.max(1, Math.round(h / 4));
    if (s.c.width !== sw || s.c.height !== sh) {
      s.c.width = sw;
      s.c.height = sh;
    }
    s.ctx.drawImage(frame, view.x, view.y, view.w, view.h, 0, 0, sw, sh);
    return s.c;
  }
}
