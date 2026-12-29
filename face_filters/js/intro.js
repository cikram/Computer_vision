// The opening screen: a camera, and glass filters that slide in front of its lens,
// while the app loads, until someone opens the camera.
import { OpeningScene, SEAT } from "./opening3d.js";

const $ = (id) => document.getElementById(id);
const mix = (a, b, t) => a + (b - a) * t;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

// the color filters of the app, as pieces of glass
const GLASS = [
  { id: "warm", name: "Warm", tint: [1, 0.56, 0.1] },
  { id: "cool", name: "Cool", tint: [0.2, 0.5, 1] },
  { id: "mono", name: "Mono", tint: [0.5, 0.5, 0.52] },
  { id: "vintage", name: "Vintage", tint: [0.9, 0.36, 0.3] },
  { id: "cinema", name: "Cinema", tint: [0.12, 0.62, 0.56] },
];
const HOLD = 2600; // time of each filter, in ms
const GAP = 1.75; // between two filters

let running = false;

const TEXT = {
  loading: ["Getting ready", "Loading the face tracking."],
  ready: ["Ready when you are", "Pick a filter, then open your camera."],
  waiting: ["Allow your camera", "Choose Allow in the message at the top of this window."],
};

/** state: "loading", "ready" (for a click) or "waiting" (for the camera permission) */
export function introState(state) {
  $("intro").dataset.state = state;
  [$("intro-status").textContent, $("intro-help").textContent] = TEXT[state];
}

/** onPick(id): called when someone chooses a filter here */
export async function openIntro(onPick = () => {}) {
  if (running) return;
  running = true;
  const intro = $("intro");
  const canvas = $("intro-art").cloneNode(); // a fresh canvas each time: its WebGL context is freed at the end
  $("intro-art").replaceWith(canvas);
  canvas.classList.remove("ready");
  const mod = (v) => ((v % GLASS.length) + GLASS.length) % GLASS.length;
  const mouse = { x: 0, y: 0 };
  const look = { x: 0, y: 0 };
  let goal = 0; // the filter in front of the lens; keeps counting past the last one
  let pos = -1.4;
  let next = performance.now() + HOLD + 900;
  let drag = null;
  let shown = -1;

  const dots = GLASS.map((g, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = g.name;
    b.onclick = () => {
      let d = i - mod(goal);
      if (Math.abs(d) > GLASS.length / 2) d -= Math.sign(d) * GLASS.length;
      goal += d;
      pick();
    };
    return b;
  });
  $("intro-filters").replaceChildren(...dots);
  const pick = () => {
    next = performance.now() + 12000; // leave the choice there for a while
    onPick(GLASS[mod(goal)].id);
  };
  const down = (ev) => {
    if (ev.target.closest("button, .intro-card")) return;
    drag = { x: ev.clientX, from: goal, moved: 0 };
  };
  const move = (ev) => {
    mouse.x = (ev.clientX / innerWidth) * 2 - 1;
    mouse.y = (ev.clientY / innerHeight) * 2 - 1;
    if (drag) drag.moved = (drag.x - ev.clientX) / (canvas.clientWidth * (innerWidth > 900 ? 0.22 : 0.5));
  };
  const up = () => {
    if (!drag) return;
    const by = Math.abs(drag.moved) > 0.15 ? Math.sign(drag.moved) * Math.max(1, Math.round(Math.abs(drag.moved))) : 0;
    goal = drag.from + by;
    drag = null;
    if (by) pick();
  };
  const key = (ev) => {
    if (!document.body.classList.contains("opening") || !/^Arrow(Left|Right)$/.test(ev.key)) return;
    ev.stopImmediatePropagation();
    goal += ev.key === "ArrowRight" ? 1 : -1;
    pick();
  };
  intro.addEventListener("pointerdown", down);
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", up);
  addEventListener("keydown", key, true);

  let art;
  try {
    const photo = new Image();
    photo.src = "assets/camera.jpg";
    await photo.decode();
    art = new OpeningScene(canvas, photo);
    const t0 = performance.now();
    let last = t0;
    const draw = (now) => {
      const [cw, ch] = [canvas.clientWidth, canvas.clientHeight];
      if (!cw || !ch) return;
      const px = Math.min(devicePixelRatio || 1, 1.5, 1600 / cw);
      const dt = Math.min(100, now - last);
      last = now;
      if (!calm && !drag && now > next) {
        goal++;
        next = now + HOLD;
      }
      const want = drag ? drag.from + drag.moved : goal;
      pos = calm ? want : mix(pos, want, 1 - Math.exp(-dt / 170));
      const near = mod(Math.round(want));
      if (near !== shown) {
        shown = near;
        dots.forEach((d, i) => d.setAttribute("aria-pressed", i === near));
      }
      const ease = 1 - Math.exp(-dt / 260);
      look.x = mix(look.x, mouse.x, ease);
      look.y = mix(look.y, mouse.y, ease);

      const wide = cw > 900;
      const unit = (wide ? Math.min(cw * 0.16, ch * 0.29) : Math.min(cw * 0.3, ch * 0.16)) * px;
      const [w, h] = [Math.round(cw * px), Math.round(ch * px)];
      const light = [0, 0, 0];
      let sum = 0;
      let seated = 0;
      const filters = GLASS.map((g, i) => {
        let d = mod(i - pos + GLASS.length / 2) - GLASS.length / 2; // place in the row, 0: in front of the lens
        const k = Math.exp(-d * d * 5);
        sum += k;
        g.tint.forEach((v, c) => (light[c] += v * k));
        const seat = Math.exp(-d * d * 22); // the last bit: it goes on the lens
        seated = Math.max(seated, seat);
        const far = Math.min(1, Math.abs(d));
        return {
          tint: g.tint,
          light: 1 - seat * 0.7,
          turn: SEAT.turn + (d > 0 ? 0.22 : -0.5) * far,
          scale: 0.86,
          // they wait on the right, and leave across the camera to the left
          offset: [d * (d > 0 ? GAP : 4.4), 0, SEAT.z + 0.5 * (1 - seat) - (d > 0 ? 0.5 * d : 0)],
        };
      });
      const sway = calm ? 0 : Math.sin((now - t0) / 2600) * 0.03;
      art.draw({
        w, h, unit, filters,
        middle: wide ? [cw < 1250 ? 0.32 : 0.29, -0.26] : [0.62, 0.07],
        yaw: sway + look.x * 0.07,
        pitch: look.y * 0.04,
        tint: light.map((v) => v / (sum || 1)),
        seat: seated,
      });
    };
    draw(performance.now());
    canvas.classList.add("ready");
    await new Promise((done) => {
      let closing = 0;
      const step = (now) => {
        if (!document.body.classList.contains("opening")) closing ||= now;
        if (closing && now - closing > 900) return done();
        try {
          draw(now);
        } catch (err) {
          console.error(err);
          return done();
        }
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  } catch (err) {
    console.error(err); // the text and buttons still work without the picture
  } finally {
    art?.free();
    intro.removeEventListener("pointerdown", down);
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", up);
    removeEventListener("keydown", key, true);
    running = false;
  }
}
