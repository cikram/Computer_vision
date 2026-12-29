// Names above heads. Works like face_recognition in Python: 128 numbers per face, compared by distance.
// Everything stays in this browser (localStorage). Photos are not kept, only the numbers and a tiny portrait.
const KEY = "visage.people"; // the app's first name: kept so saved data still loads
let api = null;
let loading = null;

export const people = {
  list: JSON.parse(localStorage.getItem(KEY) || "[]"),
  show: true,
  strictness: 0.5,
  busy: false,
  known: new Map(), // face id -> {name, distance, next}

  save() {
    localStorage.setItem(KEY, JSON.stringify(this.list));
    this.known.clear();
  },

  load() {
    loading ??= (async () => {
      const mod = await import("../vendor/face-api/face-api.esm.js");
      const base = new URL("../vendor/face-api/models", import.meta.url).href;
      await mod.tf.setBackend("webgl").catch(() => mod.tf.setBackend("cpu"));
      await mod.tf.ready();
      await Promise.all([
        mod.nets.tinyFaceDetector.loadFromUri(base),
        mod.nets.faceLandmark68Net.loadFromUri(base),
        mod.nets.faceRecognitionNet.loadFromUri(base),
      ]);
      // The very first run of each network (and of each picture size) gives a wrong, empty
      // answer on some graphics cards. A run on a blank picture gets that out of the way.
      const blank = document.createElement("canvas");
      blank.width = blank.height = 150;
      blank.getContext("2d").fillRect(0, 0, 150, 150);
      for (const inputSize of [320, 416, 608, 832]) {
        await mod.detectAllFaces(blank, new mod.TinyFaceDetectorOptions({ inputSize }));
      }
      await mod.nets.faceLandmark68Net.detectLandmarks(blank);
      await mod.nets.faceRecognitionNet.computeFaceDescriptor(blank);
      api = mod;
    })();
    return loading;
  },

  async describe(canvas, inputSize = 320) {
    await this.load();
    const options = new api.TinyFaceDetectorOptions({ inputSize, scoreThreshold: 0.35 });
    const found = await api.detectSingleFace(canvas, options).withFaceLandmarks().withFaceDescriptor();
    return found ? { descriptor: found.descriptor, box: found.detection.box, canvas } : null;
  },

  /** Boxes of all faces in a photo, small ones included. */
  async findAll(canvas) {
    await this.load();
    const options = new api.TinyFaceDetectorOptions({ inputSize: 832, scoreThreshold: 0.4 });
    return (await api.detectAllFaces(canvas, options)).map((d) => d.box);
  },

  /** Learn a face from a canvas. Adding the same name again adds another example. */
  async add(name, canvas) {
    let found = (await this.describe(canvas)) || (await this.describe(canvas, 608));
    if (!found) {
      // a face that fills the whole photo is only found with some space around it
      const wide = document.createElement("canvas");
      wide.width = canvas.width * 2;
      wide.height = canvas.height * 2;
      const ctx = wide.getContext("2d");
      ctx.fillStyle = "#888";
      ctx.fillRect(0, 0, wide.width, wide.height);
      ctx.drawImage(canvas, canvas.width / 2, canvas.height / 2);
      found = await this.describe(wide, 416);
    }
    if (!found) return false;
    const { box } = found;
    const portrait = document.createElement("canvas");
    portrait.width = portrait.height = 96;
    const s = Math.max(box.width, box.height) * 1.5;
    portrait.getContext("2d").drawImage(found.canvas, box.x + box.width / 2 - s / 2, box.y + box.height / 2 - s / 2, s, s, 0, 0, 96, 96);
    const old = this.list.find((p) => p.name.toLowerCase() === name.toLowerCase());
    const numbers = Array.from(found.descriptor, (v) => Math.round(v * 1e5) / 1e5);
    if (old) old.examples.push(numbers);
    else this.list.push({ name, portrait: portrait.toDataURL("image/jpeg", 0.8), examples: [numbers] });
    this.save();
    return true;
  },

  remove(name) {
    this.list = this.list.filter((p) => p.name !== name);
    this.save();
  },

  /** The closest person, if close enough (code_lab - 7.py takes the first match instead). */
  match(descriptor) {
    let best = { name: null, distance: Infinity };
    for (const p of this.list) {
      for (const ex of p.examples) {
        let d = 0;
        for (let i = 0; i < 128; i++) d += (ex[i] - descriptor[i]) ** 2;
        d = Math.sqrt(d);
        if (d < best.distance) best = { name: p.name, distance: d };
      }
    }
    return best;
  },

  nameOf(id) {
    const k = this.known.get(id);
    return k && k.name && k.distance <= this.strictness ? k.name : null;
  },

  /** Called on every frame: checks one face at a time, now and then. */
  async watch(frame, faces) {
    if (!this.show || !this.list.length || this.busy) return;
    const now = performance.now();
    const face = faces.find((f) => (this.known.get(f.id)?.next ?? 0) < now);
    if (!face) return;
    this.busy = true;
    try {
      const xs = [];
      const ys = [];
      for (let i = 0; i < 478; i++) {
        xs.push(face.lm[i * 3] * frame.width);
        ys.push(face.lm[i * 3 + 1] * frame.height);
      }
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const s = Math.max(x1 - x0, y1 - y0) * 1.7;
      const c = document.createElement("canvas");
      c.width = c.height = 320;
      c.getContext("2d").drawImage(frame, (x0 + x1) / 2 - s / 2, (y0 + y1) / 2 - s / 2, s, s, 0, 0, 320, 320);
      const found = await this.describe(c);
      const hit = found ? this.match(found.descriptor) : { name: null, distance: Infinity };
      const sure = hit.distance <= this.strictness;
      this.known.set(face.id, { ...hit, next: performance.now() + (sure ? 8000 : 1500) });
    } catch (err) {
      console.error("Recognition failed:", err);
      this.known.set(face.id, { name: null, distance: Infinity, next: performance.now() + 5000 });
    } finally {
      this.busy = false;
    }
  },
};
