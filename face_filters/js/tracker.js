// Face tracking and person segmentation (MediaPipe), with smoothing.
import { FaceLandmarker, ImageSegmenter } from "../vendor/mediapipe/vision_bundle.mjs";

const BASE = new URL("../vendor/mediapipe/", import.meta.url).href;
const FILES = {
  wasmLoaderPath: BASE + "wasm/vision_wasm_internal.js",
  wasmBinaryPath: BASE + "wasm/vision_wasm_internal.wasm",
};
const N = 478 * 3; // 478 points, x y z

/** One Euro filter on a whole array: steady when the face is still, quick when it moves. */
class OneEuro {
  constructor(minCutoff = 1.6, beta = 14) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.x = null;
    this.dx = null;
  }
  static alpha(cutoff, dt) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }
  apply(values, dt) {
    if (!this.x) {
      this.x = Float32Array.from(values);
      this.dx = new Float32Array(values.length);
      return this.x;
    }
    const ad = OneEuro.alpha(1, dt);
    for (let i = 0; i < values.length; i++) {
      const d = (values[i] - this.x[i]) / dt;
      this.dx[i] += ad * (d - this.dx[i]);
      const a = OneEuro.alpha(this.minCutoff + this.beta * Math.abs(this.dx[i]), dt);
      this.x[i] += a * (values[i] - this.x[i]);
    }
    return this.x;
  }
}

async function withFallback(create) {
  try {
    return await create("GPU");
  } catch (err) {
    console.warn("GPU unavailable, using the CPU instead:", err);
    return create("CPU");
  }
}

export class Tracker {
  constructor() {
    this.faces = [];
    this.nextId = 1;
    this.lastTime = 0;
    this.stamp = 0;
    this.maskCanvas = document.createElement("canvas");
    this.maskReady = false;
    this.small = document.createElement("canvas");
    this.small.width = this.small.height = 256;
    this.smallCtx = this.small.getContext("2d", { willReadFrequently: true });
  }

  async init() {
    this.landmarker = await withFallback((delegate) =>
      FaceLandmarker.createFromOptions(FILES, {
        baseOptions: { modelAssetPath: BASE + "face_landmarker.task", delegate },
        runningMode: "VIDEO",
        numFaces: 4,
        outputFaceBlendshapes: true,
      }),
    );
  }

  /** Forget everything: called when the source changes. */
  reset() {
    this.faces = [];
    this.maskReady = false;
    this.prevMask = null;
  }

  tick() {
    // MediaPipe needs strictly increasing timestamps
    this.stamp = Math.max(this.stamp + 1, Math.round(performance.now()));
    return this.stamp;
  }

  /** Detect faces in a canvas. Returns [{id, lm (normalized x,y,z), smile, jaw}]. */
  detect(frame, still = false) {
    const now = performance.now();
    const dt = Math.min(0.2, Math.max(0.008, (now - this.lastTime) / 1000));
    const paused = now - this.lastTime > 250; // old positions are useless after a pause
    this.lastTime = now;
    const result = this.landmarker.detectForVideo(frame, this.tick());
    const previous = this.faces.slice();
    this.faces = result.faceLandmarks.map((points, i) => {
      const raw = new Float32Array(N);
      for (let k = 0; k < 478; k++) {
        raw[k * 3] = points[k].x;
        raw[k * 3 + 1] = points[k].y;
        raw[k * 3 + 2] = points[k].z;
      }
      // same person as in the last frame? compare nose positions with the face size
      const size = Math.hypot(raw[263 * 3] - raw[33 * 3], raw[263 * 3 + 1] - raw[33 * 3 + 1]);
      let best = -1;
      let bestDist = size * 1.6;
      previous.forEach((f, j) => {
        const d = Math.hypot(f.lm[3] - raw[3], f.lm[4] - raw[4]);
        if (d < bestDist) {
          bestDist = d;
          best = j;
        }
      });
      const old = best >= 0 ? previous.splice(best, 1)[0] : null;
      if (old && paused) old.filter = new OneEuro();
      const face = old || { id: this.nextId++, filter: new OneEuro(), smile: 0, jaw: 0, born: now };
      face.lm = still ? raw : face.filter.apply(raw, dt);
      const shapes = result.faceBlendshapes?.[i]?.categories;
      if (shapes) {
        const get = (name) => shapes.find((c) => c.categoryName === name)?.score ?? 0;
        const smile = (get("mouthSmileLeft") + get("mouthSmileRight")) / 2;
        face.smile += (smile - face.smile) * (still ? 1 : 0.4);
        face.jaw += (get("jawOpen") - face.jaw) * (still ? 1 : 0.4);
      }
      return face;
    });
    return this.faces;
  }

  /**
   * Faces of a photo. The live tracker misses small faces, so each box found by the
   * other detector is enlarged and tracked on its own. Adds to the faces already found.
   */
  async detectPhoto(frame, boxes) {
    this.closeUp ??= await withFallback((delegate) =>
      FaceLandmarker.createFromOptions(FILES, {
        baseOptions: { modelAssetPath: BASE + "face_landmarker.task", delegate },
        runningMode: "IMAGE",
        numFaces: 1,
        outputFaceBlendshapes: true,
      }),
    );
    const W = frame.width;
    const H = frame.height;
    const faces = this.faces.slice();
    const crop = document.createElement("canvas");
    crop.width = crop.height = 512;
    const ctx = crop.getContext("2d");
    for (const b of boxes.slice(0, 24)) {
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      if (faces.some((f) => Math.hypot(f.lm[3] * W - cx, f.lm[4] * H - cy) < b.width * 0.6)) continue;
      const s = Math.max(b.width, b.height) * 1.9;
      ctx.clearRect(0, 0, 512, 512);
      ctx.drawImage(frame, cx - s / 2, cy - s / 2, s, s, 0, 0, 512, 512);
      const result = this.closeUp.detect(crop);
      const points = result.faceLandmarks[0];
      if (!points) continue;
      const lm = new Float32Array(N);
      for (let k = 0; k < 478; k++) {
        lm[k * 3] = (cx + (points[k].x - 0.5) * s) / W;
        lm[k * 3 + 1] = (cy + (points[k].y - 0.5) * s) / H;
        lm[k * 3 + 2] = (points[k].z * s) / W;
      }
      const score = (name) => result.faceBlendshapes?.[0]?.categories.find((c) => c.categoryName === name)?.score ?? 0;
      faces.push({ id: this.nextId++, filter: new OneEuro(), lm, smile: (score("mouthSmileLeft") + score("mouthSmileRight")) / 2, jaw: score("jawOpen") });
    }
    return faces;
  }

  async loadSegmenter() {
    this.segmenterPromise ??= withFallback((delegate) =>
      ImageSegmenter.createFromOptions(FILES, {
        baseOptions: { modelAssetPath: BASE + "selfie_segmenter.tflite", delegate },
        runningMode: "VIDEO",
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      }),
    ).then((s) => (this.segmenter = s));
    return this.segmenterPromise;
  }

  /** Update maskCanvas: opaque where there is a person, transparent elsewhere. */
  segment(frame, still = false) {
    if (!this.segmenter) {
      this.loadSegmenter();
      return;
    }
    this.smallCtx.drawImage(frame, 0, 0, 256, 256);
    this.segmenter.segmentForVideo(this.small, this.tick(), (result) => {
      const mask = result.confidenceMasks[0];
      const { width, height } = mask;
      const values = mask.getAsFloat32Array();
      if (this.maskCanvas.width !== width || !this.maskData) {
        this.maskCanvas.width = width;
        this.maskCanvas.height = height;
        this.maskCtx = this.maskCanvas.getContext("2d");
        this.maskData = this.maskCtx.createImageData(width, height);
        this.prevMask = null;
      }
      if (!this.prevMask) this.prevMask = Float32Array.from(values);
      const px = this.maskData.data;
      const keep = still ? 0 : 0.45; // blend with the last mask so the edge does not flicker
      for (let i = 0; i < values.length; i++) {
        // big change = the person moved: follow at once, without a ghost behind them
        const mix = keep * Math.max(0, 1 - 2.5 * Math.abs(values[i] - this.prevMask[i]));
        const v = (this.prevMask[i] = this.prevMask[i] * mix + values[i] * (1 - mix));
        const t = Math.min(1, Math.max(0, (v - 0.08) / 0.7));
        px[i * 4 + 3] = 255 * t * t * (3 - 2 * t);
      }
      this.maskCtx.putImageData(this.maskData, 0, 0);
      this.maskReady = true;
    });
  }
}
