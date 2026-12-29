// Iris: camera, swiping, adjustments and capture.
import { CATEGORIES, FILTERS, defaults } from "./filters.js";
import { Engine } from "./engine.js";
import { Tracker } from "./tracker.js";
import { people } from "./people.js";
import { introState, openIntro } from "./intro.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const icon = (name) => {
  const t = document.createElement("template");
  t.innerHTML = `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  return t.content.firstChild;
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

let maxSide = 1280; // working size: sharp enough, and fast. Lowered on slow computers
const screen = $("screen");
const screenCtx = screen.getContext("2d");
const frame = document.createElement("canvas"); // the current picture, before filters
const frameCtx = frame.getContext("2d", { willReadFrequently: false });
const next = document.createElement("canvas"); // the incoming filter during a swipe
const nextCtx = next.getContext("2d");
const glowCtx = $("glow").getContext("2d");
const video = el("video", { playsInline: true, muted: true });

const tracker = new Tracker();
let engine;
let thumbs;

// ------------------------------------------------------------------ state
const STORE = "visage.state"; // the app's first name: kept so saved data still loads
const saved = JSON.parse(localStorage.getItem(STORE) || "{}");
const state = {
  category: CATEGORIES.some((c) => c.id === saved.category) ? saved.category : "face",
  looks: { face: "aviator", makeup: null, fun: null, color: null, background: null, ...saved.looks },
  values: saved.values || {},
  source: null, // {kind: "camera" | "video" | "photo", node}
  mirror: true,
  compare: false,
  split: 0.5,
  timer: 0,
  mode: "photo",
  sound: false,
  swipe: null, // {to: filter id or null, dx: -1..1}
  assets: {},
};
for (const [c, id] of Object.entries(state.looks)) if (id && FILTERS[id]?.category !== c) state.looks[c] = null;

const save = () => localStorage.setItem(STORE, JSON.stringify({ category: state.category, looks: state.looks, values: state.values }));
const cache = {};
const settings = (id) => (cache[id] ??= { ...defaults(id), ...state.values[id] });
const setValue = (id, key, value) => {
  (state.values[id] ??= {})[key] = value;
  delete cache[id];
  save();
};
const category = () => CATEGORIES.find((c) => c.id === state.category);
const choices = () => [null, ...category().filters.map((f) => f.id)];
const nameOf = (id) => (id ? FILTERS[id].name : "No filter");

// ------------------------------------------------------------------ source: camera, video or photo
let stream = null;
let cameras = [];
let stillCount = 0;

function stopSource() {
  if (recorder) stopRecording();
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  video.pause();
  video.srcObject = null;
  if (video.src) {
    URL.revokeObjectURL(video.src);
    video.removeAttribute("src");
    video.load();
  }
  tracker.reset();
  people.known.clear();
  cameraJob++;
  state.source = null;
  state.photoFaces = null;
  photoJob++;
  lastTime = -1;
  stillCount = 0;
}

let cameraJob = 0; // changes when another source is chosen while the browser is still asking

async function startCamera(deviceId) {
  stopSource();
  const job = cameraJob;
  $("blocked").hidden = true;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: "Unsupported" });
    const opened = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: "user" }) },
    });
    if (job !== cameraJob) return opened.getTracks().forEach((t) => t.stop());
    stream = opened;
    video.srcObject = stream;
    video.loop = false;
    await video.play();
    const track = stream.getVideoTracks()[0];
    const setup = track.getSettings();
    track.addEventListener("ended", () => showBlocked({ name: "Lost" }));
    cameras = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
    state.device = setup.deviceId;
    setMirror(setup.facingMode !== "environment");
    useSource("camera", video);
  } catch (err) {
    if (job !== cameraJob) return;
    console.warn("Camera:", err);
    showBlocked(err);
  }
}

function showBlocked(err) {
  const text = {
    NotAllowedError: ["Your camera is blocked", "Click the camera icon in the address bar, allow the camera, then try again. You can also use a photo."],
    NotFoundError: ["No camera found", "Connect a camera and try again, or use a photo."],
    NotReadableError: ["Your camera is busy", "Another app is using it. Close that app and try again, or use a photo."],
    Lost: ["Your camera was disconnected", "Connect it again, or use a photo."],
    Unsupported: ["This page can't use the camera", "Open the app with start.bat, at http://localhost:8765."],
  }[err.name] || ["Your camera didn't start", "Try again, or use a photo."];
  stopSource();
  $("blocked-title").textContent = text[0];
  $("blocked-text").textContent = text[1];
  $("retry").textContent = err.name === "NotAllowedError" ? "Allow camera" : "Try again";
  $("blocked").hidden = false;
  $("view").hidden = true;
  $("shutter").disabled = true;
  $("to-camera").hidden = true;
  document.body.classList.remove("opening");
}

function useSource(kind, node) {
  state.source = { kind, node };
  $("blocked").hidden = true;
  $("view").hidden = false;
  $("shutter").disabled = false;
  $("to-camera").hidden = kind === "camera";
  $("flip").hidden = kind !== "camera" || cameras.length < 2;
  grabFrame();
  fit();
  document.body.classList.remove("opening");
  caption();
}

async function openMedia(file) {
  const url = URL.createObjectURL(file);
  try {
    if (file.type.startsWith("video/")) {
      stopSource();
      video.src = url;
      video.loop = true;
      await video.play();
      setMirror(false);
      useSource("video", video);
    } else {
      const img = new Image();
      img.src = url;
      await img.decode();
      stopSource();
      setMirror(false);
      useSource("photo", img);
      findPhotoFaces();
    }
  } catch (err) {
    console.error("Could not open the file:", err);
    showBlocked({ name: "File" });
    $("blocked-title").textContent = "This file can't be opened";
    $("blocked-text").textContent = "Choose a JPG, PNG, WebP, MP4 or WebM file.";
  }
}

function setMirror(on) {
  state.mirror = on;
  $("mirror").setAttribute("aria-pressed", on);
  stillCount = 0;
  if (state.source?.kind === "photo") findPhotoFaces();
}

/** Photos: look for small faces too (group pictures). */
let photoJob = 0;
async function findPhotoFaces() {
  const job = ++photoJob;
  state.photoFaces = null;
  tracker.faces = [];
  if (state.source?.kind !== "photo") return;
  try {
    grabFrame();
    tracker.detect(frame, true);
    const boxes = await people.findAll(frame);
    if (job !== photoJob) return;
    const faces = await tracker.detectPhoto(frame, boxes);
    if (job !== photoJob) return;
    state.photoFaces = tracker.faces = faces;
  } catch (err) {
    console.error("Small faces:", err); // the normal detection still works
  }
}

function grabFrame() {
  const { node } = state.source;
  const w = node.videoWidth || node.naturalWidth;
  const h = node.videoHeight || node.naturalHeight;
  if (!w) return false;
  const k = Math.min(1, maxSide / Math.max(w, h));
  const W = Math.round(w * k);
  const H = Math.round(h * k);
  if (frame.width !== W || frame.height !== H) {
    for (const c of [frame, screen, next]) {
      c.width = W;
      c.height = H;
    }
    fit();
  }
  frameCtx.setTransform(state.mirror ? -1 : 1, 0, 0, 1, state.mirror ? W : 0, 0);
  frameCtx.drawImage(node, 0, 0, W, H);
  return true;
}

function fit() {
  const box = $("stage").getBoundingClientRect();
  if (!frame.width || !box.width) return;
  const k = Math.min(box.width / frame.width, box.height / frame.height);
  $("view").style.width = `${Math.floor(frame.width * k)}px`;
  $("view").style.height = `${Math.floor(frame.height * k)}px`;
}

// ------------------------------------------------------------------ main loop
let lastTime = -1;
let lastThumb = 0;
let thumbIndex = 0;
let count = 0;

function draw(ctx, looks) {
  const mask = looks.background && tracker.maskReady ? tracker.maskCanvas : null;
  const heads = engine.render(ctx, screen.width, screen.height, frame, { x: 0, y: 0, w: frame.width, h: frame.height },
    tracker.faces, looks, settings, { mask, assets: state.assets });
  return heads;
}

function drawNames(ctx) {
  if (!people.show || !people.list.length) return;
  for (const f of tracker.faces) {
    const name = people.nameOf(f.id);
    if (!name) continue;
    const W = frame.width;
    const H = frame.height;
    const e = Math.hypot((f.lm[789] - f.lm[99]) * W, (f.lm[790] - f.lm[100]) * H);
    const tall = ["crown", "fedora", "beanie"].includes(state.looks.face) ? 1.15 : 0.45;
    const size = clamp(e * 0.21, 15, 34);
    ctx.save();
    ctx.font = `600 ${size}px Geist, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const w = ctx.measureText(name).width + size * 1.3;
    const h = size * 1.75;
    const x = clamp(f.lm[30] * W, w / 2 + 8, W - w / 2 - 8);
    const y = Math.max(h / 2 + 8, f.lm[31] * H - e * tall);
    ctx.fillStyle = "rgba(14,14,15,.78)";
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - h / 2, w, h, h * 0.36);
    ctx.fill();
    ctx.fillStyle = "#f5c84b";
    ctx.fillText(name, x, y + size * 0.04);
    ctx.restore();
  }
}

function paint({ clean = false } = {}) {
  const W = screen.width;
  const H = screen.height;
  screenCtx.setTransform(1, 0, 0, 1, 0, 0);
  draw(screenCtx, state.looks);
  const s = state.swipe;
  if (s && Math.abs(s.dx) > 0.001 && !clean) {
    // the next filter wipes across the picture, following the finger
    draw(nextCtx, { ...state.looks, [state.category]: s.to });
    const edge = s.dx < 0 ? W * (1 + s.dx) : W * s.dx;
    const [x, w] = s.dx < 0 ? [edge, W - edge] : [0, edge];
    if (w >= 1) screenCtx.drawImage(next, x, 0, w, H, x, 0, w, H);
    screenCtx.fillStyle = "rgba(255,255,255,.85)";
    screenCtx.fillRect(edge - 1, 0, 2, H);
  }
  drawNames(screenCtx);
  if (state.compare && !clean) {
    const w = Math.round(W * state.split);
    if (w >= 1) screenCtx.drawImage(frame, 0, 0, w, H, 0, 0, w, H);
  }
}

function paintThumb() {
  const items = [...$("track").children];
  if (!items.length) return;
  const box = $("carousel").getBoundingClientRect();
  for (let i = 0; i < items.length; i++) {
    const item = items[(thumbIndex + i) % items.length];
    const r = item.getBoundingClientRect();
    if (r.right < box.left || r.left > box.right) continue;
    thumbIndex = (thumbIndex + i + 1) % items.length;
    const c = item.querySelector("canvas");
    const face = tracker.faces[0];
    const W = frame.width;
    const H = frame.height;
    let size = Math.min(W, H);
    let cx = W / 2;
    let cy = H / 2;
    if (face) {
      const e = Math.hypot((face.lm[789] - face.lm[99]) * W, (face.lm[790] - face.lm[100]) * H);
      const wide = state.category === "background" || ["crown", "fedora", "beanie", "hearts", "bulb"].includes(item.dataset.id);
      size = Math.min(size, e * (wide ? 4 : 2.9));
      cx = face.lm[168 * 3] * W;
      cy = face.lm[168 * 3 + 1] * H + e * (wide ? -0.25 : 0.42);
    }
    const view = { x: clamp(cx - size / 2, 0, W - size), y: clamp(cy - size / 2, 0, H - size), w: size, h: size };
    const mask = state.category === "background" && tracker.maskReady ? tracker.maskCanvas : null;
    thumbs.render(c.getContext("2d"), 168, 168, frame, view, face ? [face] : [], { [state.category]: item.dataset.id || null }, settings,
      { mask, assets: state.assets, preview: true });
    return;
  }
}

function tick() {
  const src = state.source;
  if (!src) return;
  const still = src.kind === "photo";
  const fresh = still ? stillCount < 8 : src.node.readyState >= 2 && src.node.currentTime !== lastTime;
  if (fresh) {
    if (!still) lastTime = src.node.currentTime;
    else stillCount++;
    if (!grabFrame()) return;
    if (!still || !state.photoFaces) tracker.detect(frame, still);
    const needMask = state.looks.background || state.category === "background";
    if (needMask) {
      tracker.segment(frame, still);
      if (still && !tracker.maskReady) stillCount = 0; // wait until the model is loaded
    }
  }
  people.watch(frame, tracker.faces);
  paint();
  const now = performance.now();
  if (now - lastThumb > (pace > 30 ? 220 : 70) && !state.swipe) {
    lastThumb = now;
    paintThumb();
  }
  if (count++ % 8 === 0) glowCtx.drawImage(screen, 0, 0, 32, 18);
}

let pace = 16; // average time between two pictures on screen, in ms
let slow = 0;
let before = 0;
function loop(now = 0) {
  requestAnimationFrame(loop);
  const gap = now - before;
  before = now;
  if (gap < 150) pace += (gap - pace) * 0.05; // longer gaps: the tab was in the background
  slow = pace > 42 && gap < 150 && state.source?.kind === "camera" ? slow + 1 : 0;
  if (slow > 90 && maxSide > 960 && !recorder) maxSide = 960;
  try {
    tick();
  } catch (err) {
    if (loop.error !== err.message) console.error(err); // once, not 60 times per second
    loop.error = err.message;
  }
}

// ------------------------------------------------------------------ choosing filters
function select(id, { quiet = false } = {}) {
  state.looks[state.category] = id;
  state.swipe = null;
  if (state.source?.kind === "photo") stillCount = Math.min(stillCount, 6);
  save();
  center();
  drawPanel();
  drawTabs();
  if (!quiet) caption();
}

/** Slide to a filter, as if swiped. dir: 1 next, -1 previous */
function slideTo(id, dir) {
  if (id === state.looks[state.category]) return;
  finishSlide?.();
  const from = state.swipe?.to === id ? state.swipe.dx : 0;
  const goal = -dir;
  const start = performance.now();
  const time = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 420 * Math.abs(goal - from);
  state.swipe = { to: id, dx: from };
  center(id);
  let done = false;
  finishSlide = () => {
    if (done) return;
    done = true;
    finishSlide = null;
    select(id);
  };
  const end = finishSlide;
  const step = (now) => {
    if (done) return;
    const t = clamp((now - start) / time, 0, 1);
    if (t >= 1) return end();
    state.swipe = { to: id, dx: from + (goal - from) * (1 - (1 - t) ** 3) };
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
let finishSlide = null;

function neighbor(dir) {
  const list = choices();
  const i = list.indexOf(state.looks[state.category]);
  return list[(i + dir + list.length) % list.length];
}
const move = (dir) => {
  finishSlide?.();
  slideTo(neighbor(dir), dir);
};

function setCategory(id) {
  finishSlide?.();
  state.category = id;
  save();
  drawTabs();
  drawCarousel();
  drawPanel();
  if (state.source?.kind === "photo") stillCount = Math.min(stillCount, 6);
}

let captionTimer;
function caption() {
  const id = state.looks[state.category];
  const hint = FILTERS[id]?.hint;
  $("caption").replaceChildren(nameOf(id), ...(hint ? [el("small", { textContent: hint })] : []));
  $("caption").style.opacity = 1;
  clearTimeout(captionTimer);
  captionTimer = setTimeout(() => ($("caption").style.opacity = 0), hint ? 3200 : 1300);
}

function drawTabs() {
  $("tabs").replaceChildren(...CATEGORIES.map((c) => {
    const b = el("button", { textContent: c.name, className: state.looks[c.id] ? "on" : "", onclick: () => setCategory(c.id) });
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", c.id === state.category);
    return b;
  }));
}

function drawCarousel() {
  thumbIndex = 0;
  $("track").replaceChildren(...choices().map((id) => {
    const c = el("canvas", { width: 168, height: 168 });
    const pic = el("span", {}, c);
    if (!id) pic.append(icon("none"));
    const item = el("button", { className: "item" }, pic, id ? FILTERS[id].name : "None");
    item.dataset.id = id || "";
    item.setAttribute("role", "option");
    return item;
  }));
  center();
}

let offset = 0;
function center(id = state.looks[state.category]) {
  const items = [...$("track").children];
  const i = Math.max(0, choices().indexOf(id));
  items.forEach((n, k) => n.setAttribute("aria-selected", k === i));
  offset = -(i * 96 + 42);
  $("track").style.transform = `translateX(${offset}px)`;
}

// ------------------------------------------------------------------ adjustments
function drawPanel() {
  const id = state.looks[state.category];
  $("panel-title").textContent = nameOf(id);
  $("reset").hidden = !id;
  const params = id ? FILTERS[id].params : [];
  $("params").replaceChildren(...(id ? params.map((p) => control(id, p)) : [el("p", { className: "note", textContent: "Pick a filter below to adjust it. You can combine one filter from each category." })]));
  const active = CATEGORIES.filter((c) => state.looks[c.id]);
  $("look").replaceChildren(...(active.length ? active.map((c) => {
    const name = FILTERS[state.looks[c.id]].name;
    const chip = el("button", { className: "chip", title: `Remove ${name}`, onclick: () => {
      finishSlide?.();
      state.looks[c.id] = null;
      select(state.looks[state.category], { quiet: true });
    } }, name, icon("close"));
    chip.setAttribute("aria-label", `Remove ${name}`);
    return chip;
  }) : [el("span", { className: "note", textContent: "Nothing applied" })]));
}

function slider(p, value, onInput) {
  const id = `r-${p.key}-${Math.random().toString(36).slice(2, 7)}`;
  const text = (v) => `${p.min < 0 && v > 0 ? "+" : ""}${p.step < 1 ? Number(v).toFixed(p.step < 0.1 ? 2 : 1) : v}${p.unit === "px" ? " px" : p.unit || ""}`;
  const out = el("output", { textContent: text(value) });
  const input = el("input", { type: "range", id, min: p.min, max: p.max, step: p.step });
  input.value = value;
  const fill = () => input.style.setProperty("--p", `${((input.value - p.min) / (p.max - p.min)) * 100}%`);
  fill();
  input.oninput = () => {
    out.textContent = text(Number(input.value));
    fill();
    onInput(Number(input.value));
  };
  return el("div", {}, el("div", { className: "param-top" }, el("label", { htmlFor: id, textContent: p.label }), out), input);
}

function control(id, p) {
  const value = settings(id)[p.key];
  if (p.type === "range") return slider(p, value, (v) => setValue(id, p.key, v));
  const top = el("div", { className: "param-top" }, el("span", { textContent: p.label }));
  if (p.type === "color") {
    const row = el("div", { className: "swatches" });
    row.setAttribute("role", "radiogroup");
    row.setAttribute("aria-label", p.label);
    const mark = (v) => row.querySelectorAll(".swatch").forEach((s) => s.setAttribute("aria-checked", s.dataset.c === v));
    for (const c of p.swatches) {
      const s = el("button", { className: "swatch", onclick: () => { setValue(id, p.key, c); mark(c); } });
      s.dataset.c = c;
      s.style.setProperty("--c", c);
      s.setAttribute("role", "radio");
      s.setAttribute("aria-label", `${p.label} ${c}`);
      row.append(s);
    }
    const pick = el("input", { type: "color", value, oninput: () => { setValue(id, p.key, pick.value); mark(pick.value); } });
    pick.setAttribute("aria-label", `${p.label}: custom color`);
    row.append(el("span", { className: "custom", title: "Custom color" }, pick));
    mark(value);
    return el("div", {}, top, row);
  }
  if (p.type === "choice") {
    const seg = el("div", { className: "seg" });
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", p.label);
    for (const [v, label] of p.options) {
      const b = el("button", { textContent: label, onclick: () => {
        setValue(id, p.key, v);
        [...seg.children].forEach((x) => x.setAttribute("aria-checked", x === b));
      } });
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", v === value);
      seg.append(b);
    }
    return el("div", {}, top, seg);
  }
  // an image from the computer, for the background
  const input = el("input", { type: "file", accept: "image/*", hidden: true });
  const button = el("button", { className: "btn", textContent: state.assets.background ? "Change image" : "Choose an image", onclick: () => input.click() });
  const note = el("p", { className: "status" });
  input.setAttribute("aria-label", "Background image");
  input.onchange = async () => {
    if (!input.files[0]) return;
    try {
      state.assets.background = await createImageBitmap(input.files[0]);
      button.textContent = "Change image";
      note.textContent = "";
    } catch {
      note.textContent = "This image can't be opened. Try a JPG or PNG.";
      note.classList.add("bad");
    }
  };
  return el("div", {}, top, button, input, note);
}

$("reset").onclick = () => {
  const id = state.looks[state.category];
  if (!id) return;
  delete state.values[id];
  delete cache[id];
  save();
  drawPanel();
};

// ------------------------------------------------------------------ gestures
function onDrag(node, { start, move: onMove, end }) {
  node.addEventListener("pointerdown", (ev) => {
    if (ev.button) return;
    const x0 = ev.clientX;
    let dx = 0;
    const t0 = performance.now();
    const ctx = start(ev);
    const mv = (e) => {
      if (e.pointerId !== ev.pointerId) return;
      dx = e.clientX - x0;
      onMove(dx, ctx, e);
    };
    const up = (e) => {
      if (e.pointerId !== ev.pointerId) return;
      window.removeEventListener("pointermove", mv);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      end(dx, ctx, dx / Math.max(1, performance.now() - t0), ev);
    };
    window.addEventListener("pointermove", mv);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  });
}

const setSplit = (x) => {
  const r = screen.getBoundingClientRect();
  state.split = clamp((x - r.left) / r.width, 0, 1);
  $("split").style.setProperty("--x", `${state.split * 100}%`);
};

onDrag(screen, {
  start(ev) {
    finishSlide?.();
    const r = screen.getBoundingClientRect();
    const nearLine = state.compare && Math.abs(ev.clientX - (r.left + r.width * state.split)) < 44;
    return { split: nearLine, width: r.width };
  },
  move(dx, ctx, ev) {
    if (ctx.split) return setSplit(ev.clientX);
    const d = clamp(dx / ctx.width, -1, 1);
    state.swipe = Math.abs(d) < 0.01 ? null : { to: neighbor(d < 0 ? 1 : -1), dx: d };
  },
  end(dx, ctx, speed) {
    if (ctx.split || !state.swipe) return;
    const { to, dx: d } = state.swipe;
    if (Math.abs(d) > 0.28 || Math.abs(speed) > 0.45) slideTo(to, d < 0 ? 1 : -1);
    else state.swipe = null;
  },
});

onDrag($("carousel"), {
  start: () => ({ from: offset }),
  move(dx, ctx) {
    if (Math.abs(dx) < 5) return;
    $("carousel").classList.add("dragging");
    $("track").style.transform = `translateX(${ctx.from + dx}px)`;
  },
  end(dx, ctx, speed, ev) {
    $("carousel").classList.remove("dragging");
    const list = choices();
    if (Math.abs(dx) < 5) {
      const item = ev.target.closest(".item");
      if (item) pickItem(item);
      return;
    }
    const i = clamp(Math.round((-(ctx.from + dx) - 42) / 96), 0, list.length - 1);
    const now = list.indexOf(state.looks[state.category]);
    if (i === now) center();
    else slideTo(list[i], i > now ? 1 : -1);
  },
});
function pickItem(item) {
  const list = choices();
  const id = item.dataset.id || null;
  finishSlide?.();
  slideTo(id, list.indexOf(id) > list.indexOf(state.looks[state.category]) ? 1 : -1);
}
// keyboard activation of a thumbnail (the mouse is handled above)
$("track").addEventListener("click", (ev) => ev.detail === 0 && ev.target.closest(".item") && pickItem(ev.target.closest(".item")));

let wheelLock = 0;
$("carousel").addEventListener("wheel", (ev) => {
  ev.preventDefault();
  const d = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
  if (Math.abs(d) < 8 || performance.now() < wheelLock) return;
  wheelLock = performance.now() + 260;
  move(d > 0 ? 1 : -1);
}, { passive: false });

document.addEventListener("keydown", (ev) => {
  if (ev.target.matches("input") || document.querySelector("dialog[open]") || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const cats = CATEGORIES.map((c) => c.id);
  if (ev.key === "ArrowRight") move(1);
  else if (ev.key === "ArrowLeft") move(-1);
  else if (ev.key === " " && !ev.target.closest("button")) shoot();
  else if (ev.key.toLowerCase() === "c") toggleCompare();
  else if (cats[Number(ev.key) - 1]) setCategory(cats[Number(ev.key) - 1]);
  else return;
  ev.preventDefault();
});

let idleTimer;
const wake = () => {
  document.body.classList.remove("idle");
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => document.body.classList.add("idle"), 3000);
};
["pointermove", "pointerdown", "keydown"].forEach((t) => window.addEventListener(t, wake));

// ------------------------------------------------------------------ tools on the picture
function toggleCompare() {
  state.compare = !state.compare;
  $("compare").setAttribute("aria-pressed", state.compare);
  $("split").hidden = !state.compare;
}
$("compare").onclick = toggleCompare;
$("mirror").onclick = () => setMirror(!state.mirror);
$("flip").onclick = () => {
  const i = cameras.findIndex((c) => c.deviceId === state.device);
  startCamera(cameras[(i + 1) % cameras.length].deviceId);
};
$("timer").onclick = () => {
  state.timer = { 0: 3, 3: 10, 10: 0 }[state.timer];
  $("timer-value").textContent = state.timer ? `${state.timer}s` : "";
  $("timer").classList.toggle("on", state.timer > 0);
  $("timer").setAttribute("aria-label", state.timer ? `Timer: ${state.timer} seconds` : "Timer: off");
};

// ------------------------------------------------------------------ capture
let recorder = null;
let counting = false;
let last = null; // {url, type, name}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toLocaleString("sv").replace(/[-:]/g, "").replace(" ", "-");

async function shoot() {
  if (!state.source || counting) return;
  if (recorder) return stopRecording();
  if (state.timer) {
    counting = true;
    for (let i = state.timer; i > 0; i--) {
      $("count").textContent = i;
      await wait(1000);
    }
    $("count").textContent = "";
    counting = false;
    if (!state.source) return;
  }
  if (state.mode === "video") return startRecording();
  finishSlide?.();
  paint({ clean: true });
  const copy = document.createElement("canvas"); // the live picture keeps moving while the file is made
  copy.width = screen.width;
  copy.height = screen.height;
  copy.getContext("2d").drawImage(screen, 0, 0);
  $("flash").classList.remove("go");
  void $("flash").offsetWidth;
  $("flash").classList.add("go");
  const blob = await new Promise((r) => copy.toBlob(r, "image/png"));
  keep(blob, `iris-${stamp()}.png`, copy);
}

function keep(blob, name, picture) {
  if (last) URL.revokeObjectURL(last.url);
  last = { url: URL.createObjectURL(blob), type: blob.type, name };
  const t = document.createElement("canvas");
  t.width = t.height = 120;
  const s = Math.min(picture.width, picture.height);
  t.getContext("2d").drawImage(picture, (picture.width - s) / 2, (picture.height - s) / 2, s, s, 0, 0, 120, 120);
  $("last").style.backgroundImage = `url(${t.toDataURL("image/jpeg", 0.85)})`;
  $("last").disabled = false;
  openViewer();
}

function openViewer() {
  const media = last.type.startsWith("video")
    ? el("video", { src: last.url, controls: true, autoplay: true, loop: true, playsInline: true })
    : el("img", { src: last.url, alt: "Your photo" });
  $("viewer-media").replaceChildren(media);
  Object.assign($("viewer-save"), { href: last.url, download: last.name });
  if (!$("viewer").open) $("viewer").showModal();
}

async function startRecording() {
  counting = true;
  let mic = null;
  if (state.sound) {
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      console.warn("Microphone:", err);
      setSound(false);
    }
  }
  counting = false;
  const live = screen.captureStream(30);
  mic?.getAudioTracks().forEach((t) => live.addTrack(t));
  const type = ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
  const parts = [];
  const rec = new MediaRecorder(live, { mimeType: type, videoBitsPerSecond: 8e6 });
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const began = performance.now();
  const clock = setInterval(() => {
    const s = Math.floor((performance.now() - began) / 1000);
    $("rec-time").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }, 250);
  rec.onstop = () => {
    clearInterval(clock);
    live.getTracks().forEach((t) => t.stop());
    const base = rec.mimeType.split(";")[0];
    keep(new Blob(parts, { type: base }), `iris-${stamp()}.${base === "video/mp4" ? "mp4" : "webm"}`, screen);
  };
  rec.start(500);
  recorder = rec;
  $("rec-time").textContent = "0:00";
  $("rec").hidden = false;
  $("shutter").classList.add("recording");
  $("shutter").setAttribute("aria-label", "Stop recording");
}

function stopRecording() {
  const rec = recorder;
  recorder = null;
  $("rec").hidden = true;
  $("shutter").classList.remove("recording");
  $("shutter").setAttribute("aria-label", "Record a video");
  if (rec.state !== "inactive") rec.stop();
}

const setSound = (on) => {
  state.sound = on;
  $("sound").setAttribute("aria-pressed", on);
};
$("sound").onclick = () => setSound(!state.sound);
$("shutter").onclick = shoot;
$("last").onclick = openViewer;
$("viewer-close").onclick = () => $("viewer").close();
$("viewer").addEventListener("close", () => $("viewer-media").replaceChildren());
document.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => {
  if (recorder) return;
  state.mode = b.dataset.mode;
  document.querySelectorAll("[data-mode]").forEach((x) => x.setAttribute("aria-checked", x === b));
  const isVideo = state.mode === "video";
  $("shutter").classList.toggle("video", isVideo);
  $("shutter").setAttribute("aria-label", isVideo ? "Record a video" : "Take a photo");
  $("sound").hidden = !isVideo;
}));

// ------------------------------------------------------------------ people
function status(text, kind = "") {
  $("person-status").textContent = text;
  $("person-status").className = `status ${kind}`;
}
function drawPeople() {
  $("person-list").replaceChildren(...people.list.map((p) => {
    const remove = el("button", { className: "icon-btn", onclick: () => { people.remove(p.name); drawPeople(); } }, icon("close"));
    remove.setAttribute("aria-label", `Remove ${p.name}`);
    const n = p.examples.length;
    return el("div", { className: "person" }, el("img", { src: p.portrait, alt: "" }), el("div", {}, p.name, el("small", { textContent: `${n} ${n === 1 ? "picture" : "pictures"}` })), remove);
  }));
}
async function addPerson(canvas) {
  const name = $("person-name").value.trim();
  if (!name) {
    status("Type a name first.", "bad");
    return $("person-name").focus();
  }
  const buttons = [$("person-camera"), $("person-photo")];
  buttons.forEach((b) => (b.disabled = true));
  status("Looking for the face");
  try {
    if (await people.add(name, canvas)) {
      status(`${name} was added. A second picture makes it more reliable.`, "good");
      $("person-name").value = "";
      drawPeople();
    } else status("No face found. Use a picture where the face is clear and looks at the camera.", "bad");
  } catch (err) {
    console.error(err);
    status("The face could not be saved. Reload the page and try again.", "bad");
  }
  buttons.forEach((b) => (b.disabled = false));
}
/** Current picture, cut around the largest face */
function currentFace() {
  const faces = tracker.faces.map((f) => ({ f, e: Math.hypot(f.lm[789] - f.lm[99], f.lm[790] - f.lm[100]) })).sort((a, b) => b.e - a.e);
  const c = document.createElement("canvas");
  if (!faces.length) return null;
  const { f } = faces[0];
  const e = Math.hypot((f.lm[789] - f.lm[99]) * frame.width, (f.lm[790] - f.lm[100]) * frame.height);
  const s = e * 3.4;
  c.width = c.height = 480;
  c.getContext("2d").drawImage(frame, f.lm[3] * frame.width - s / 2, f.lm[4] * frame.height - s / 2, s, s, 0, 0, 480, 480);
  return c;
}
$("open-people").onclick = () => {
  drawPeople();
  status("");
  $("people").showModal();
};
$("people-close").onclick = () => $("people").close();
$("person-form").onsubmit = (ev) => {
  ev.preventDefault();
  const c = currentFace();
  if (c) addPerson(c);
  else status("No face in the picture right now.", "bad");
};
$("person-photo").onclick = () => {
  if ($("person-name").value.trim()) $("person-file").click();
  else addPerson();
};
$("person-file").onchange = async (ev) => {
  const file = ev.target.files[0];
  ev.target.value = "";
  if (!file) return;
  try {
    const img = await createImageBitmap(file);
    const k = Math.min(1, 900 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = img.width * k;
    c.height = img.height * k;
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    await addPerson(c);
  } catch {
    status("This image can't be opened. Try a JPG or PNG.", "bad");
  }
};
$("show-names").onchange = (ev) => (people.show = ev.target.checked);
$("strictness").append(slider({ key: "tolerance", label: "Match tolerance", min: 0.3, max: 0.7, step: 0.01, unit: "" }, people.strictness, (v) => {
  people.strictness = v;
  people.known.clear();
}));

// ------------------------------------------------------------------ the rest of the page
$("open-media").onclick = $("blocked-media").onclick = $("intro-media").onclick = () => $("media-file").click();
$("media-file").onchange = (ev) => {
  const file = ev.target.files[0];
  ev.target.value = "";
  if (file) openMedia(file);
};
$("to-camera").onclick = $("retry").onclick = () => startCamera();
$("open-panel").onclick = () => $("panel").classList.add("open");
$("panel-close").onclick = () => $("panel").classList.remove("open");
document.addEventListener("dragover", (ev) => ev.preventDefault());
document.addEventListener("drop", (ev) => {
  ev.preventDefault();
  if (ev.dataTransfer.files[0]) openMedia(ev.dataTransfer.files[0]);
});
new ResizeObserver(fit).observe($("stage"));

async function start() {
  drawTabs();
  drawCarousel();
  drawPanel();
  introState("loading");
  openIntro((id) => {
    setCategory("color");
    select(id, { quiet: true });
  });
  const progress = (v) => ($("intro-progress").style.transform = `scaleX(${v})`);
  try {
    engine = new Engine();
    thumbs = new Engine();
    progress(0.3);
    await tracker.init();
    progress(1);
    if (people.list.length) people.load().catch((err) => console.error(err));
  } catch (err) {
    console.error(err);
    showBlocked({ name: "Start" });
    $("blocked-title").textContent = "The app could not start";
    $("blocked-text").textContent = "Use a recent version of Chrome or Edge, with hardware acceleration turned on.";
    return;
  }
  if (location.hash === "#photo") {
    // start without the camera
    showBlocked({ name: "Off" });
    $("blocked-title").textContent = "Start with a photo";
    $("blocked-text").textContent = "Choose a photo or a video, or drop one here.";
    $("retry").textContent = "Use the camera";
  } else {
    // the opening screen stays until someone opens the camera, even if it is already allowed
    $("intro-start").onclick = () => {
      introState("waiting");
      startCamera();
    };
    introState("ready");
    $("intro-start").focus({ preventScroll: true });
  }
  wake();
  loop();
}
start();

// handy in the browser console
window.iris = { state, tracker, people, tick, select, setCategory, frame, screen };
