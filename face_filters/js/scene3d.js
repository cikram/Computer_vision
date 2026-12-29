// A small WebGL renderer for the accessories: smooth 3D surfaces, studio reflections, and hair.
// It draws on a transparent canvas, which is then laid over the picture.
// Local axes and units are those of head3d.js.

const MESH_VERT = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec2 t;
uniform mat3 axes; uniform vec3 origin, offset; uniform float e, scale; uniform vec2 size;
out vec3 N, P, L; out vec2 uv;
void main(){
  L = offset + p * scale;
  vec3 w = origin + e * (axes * L), v = axes * n;
  N = vec3(v.x, -v.y, -v.z); P = vec3(w.x, -w.y, -w.z) / e; uv = t;
  gl_Position = vec4(w.x / size.x * 2. - 1., 1. - w.y / size.y * 2., clamp((w.z - origin.z) / (e * 8.), -.99, .99), 1.);
}`;

const MESH_FRAG = `#version 300 es
precision highp float;
in vec3 N, P, L; in vec2 uv; out vec4 o;
uniform vec3 color, light; uniform int kind; uniform float metal, rough, inside, opacity, cut, back;
const int PLAIN = 0, FELT = 1, KNIT = 2, RIBBON = 3, GLASS = 4, GEM = 5, SKULL = 6;

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
// a photo studio: large window at the upper left, a narrow light at the right, a bright ceiling
float softbox(vec3 r, vec3 d, vec2 half_, float blur){
  vec3 a = normalize(cross(vec3(0, 1, 0), d)), b = cross(d, a);
  float z = dot(r, d); if (z <= 0.) return 0.;
  vec2 q = abs(vec2(dot(r, a), dot(r, b)) / z) - half_;
  vec2 s = smoothstep(vec2(blur), vec2(-blur), q); return s.x * s.y;
}
vec3 studio(vec3 r, float rg){
  float b = .03 + rg * .9;
  vec3 c = mix(vec3(.10, .085, .075), vec3(.50, .53, .58), smoothstep(-.5 - rg, .9, r.y));
  c *= mix(1., .72, smoothstep(.2, 1., r.z) * (1. - rg)); // the dark room behind the camera
  float power = 1. / (1. + rg * 3.5);
  c += vec3(3.4, 3.25, 3.0) * power * softbox(r, normalize(vec3(-.62, .58, .55)), vec2(.42, .5), b);
  c += vec3(1.7, 1.85, 2.1) * power * softbox(r, normalize(vec3(.86, .22, .35)), vec2(.13, .8), b);
  return c;
}
// tilt the normal with a height map, whatever the texture coordinates
vec3 bump(vec3 n, float h, float amount){
  vec3 dx = dFdx(P), dy = dFdy(P), r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - amount * g + 1e-9 * n);
}
float knit(vec2 q, out float shadow){
  float x = fract(q.x) * 2. - 1., y = fract(q.y + abs(x) * .55);
  float strand = sqrt(max(0., 1. - pow(abs(x) * 1.9 - .95, 2.))), stitch = sqrt(max(0., 1. - pow(y * 2. - 1., 2.)));
  float h = strand * (.55 + .45 * stitch);
  shadow = h; return h;
}
void main(){
  if (kind == SKULL) { if (L.y > cut) discard; o = vec4(0.); return; }
  vec3 n = normalize(N), base = pow(color, vec3(2.2)); float dark = 1., rg = rough;
  if (n.z < 0.) { n = -n; dark = inside; }
  vec3 s = n;
  if (kind == FELT) {
    float f = noise(uv * vec2(420., 210.)) + .5 * noise(uv * vec2(900., 520.));
    base *= .84 + .2 * f; n = bump(n, f, .0022);
  } else if (kind == KNIT) {
    float w = max(fwidth(uv.x), fwidth(uv.y)), keep = 1. - smoothstep(.16, .42, w), ao, h = knit(uv, ao);
    base *= mix(.72, .38 + .72 * ao, keep) * (.94 + .12 * noise(uv * 7.)); n = bump(n, h, .016 * keep);
  } else if (kind == RIBBON) {
    float keep = 1. - smoothstep(.16, .4, fwidth(uv.x)), h = .5 + .5 * cos(uv.x * 6.2832);
    base *= mix(1., .82 + .25 * h, keep); n = bump(n, h, .0035 * keep);
  }
  float v = max(n.z, 0.), fresnel = pow(1. - v, 5.);
  vec3 r = vec3(2. * n.z * n.xy, 2. * n.z * n.z - 1.);
  if (kind == GLASS) {
    float a = opacity * mix(1.08, .68, smoothstep(-.2, .24, -uv.y));
    // reflection of a window: on both lenses, and it slides when the head turns
    vec2 q = uv - vec2(-.075, .055) + n.xy * vec2(.32, .2); q.x -= q.y * .3;
    vec2 a1 = smoothstep(vec2(.012), vec2(-.012), abs(q) - vec2(.05, .075)), a2 = smoothstep(vec2(.01), vec2(-.01), abs(q - vec2(.083, 0.)) - vec2(.014, .075));
    float pane = (a1.x * a1.y + .6 * a2.x * a2.y) * smoothstep(-.11, .09, q.y);
    vec3 shine = studio(r, .0) * (.03 + .6 * fresnel) + vec3(.9, .95, 1.) * (.05 + .1 * opacity) * pane;
    // faint coating color
    shine *= mix(vec3(1.), vec3(.8, .95, 1.25), .5);
    o = vec4(pow(base * light, vec3(1. / 2.2)) * a + pow(shine * light, vec3(1. / 1.7)), clamp(a, 0., 1.)); return;
  }
  // soft light: window from the upper left, sky above, a little light from below
  float key = max(0., dot(n, normalize(vec3(-.55, .62, .56)))), wrap = max(0., (dot(n, normalize(vec3(-.55, .62, .56))) + .45) / 1.45);
  vec3 diffuse = vec3(1.05, 1.0, .94) * mix(key, wrap, .5) * .98 + mix(vec3(.17, .15, .14), vec3(.36, .38, .42), n.y * .5 + .5);
  vec3 c;
  if (kind == GEM) {
    // cut stone: every small face is flat and catches the light on its own
    vec3 f = normalize(cross(dFdx(P), dFdy(P))); if (f.z < 0.) f = -f;
    vec3 q = vec3(2. * f.z * f.xy, 2. * f.z * f.z - 1.);
    float deep = pow(max(0., dot(f, normalize(vec3(.35, -.5, .8)))), 3.);
    c = base * (.22 + .5 * diffuse + 1.6 * deep) + studio(q, .04) * (.10 + .6 * fresnel);
  } else {
    vec3 f0 = mix(vec3(.04), base, metal);
    vec3 spec = studio(r, rg) * (f0 + (max(vec3(1. - rg), f0) - f0) * fresnel);
    c = base * diffuse * (1. - metal * .8) + spec * (metal > .5 ? 1.75 : (1. - rg * .85));
    if (kind == FELT || kind == KNIT) c += (base * .8 + .02) * pow(1. - max(s.z, 0.), 3.) * .7; // light caught by the fibers
  }
  c *= dark * light;
  c = c / (1. + max(vec3(0.), c - .8) * .55); // soft highlights
  // the arms of glasses fade out before the ears
  float seen = smoothstep(back, back + .22, L.z);
  o = vec4(pow(c, vec3(1. / 2.2)), 1.) * seen;
}`;

// Hair: every strand is a thin ribbon that gets narrower. All positions are computed on the graphics card.
const HAIR_VERT = `#version 300 es
layout(location=0) in vec2 q; // x: side -1..1, y: along the strand 0..1
layout(location=1) in vec4 r; layout(location=2) in float r5;
uniform vec2 A[19], B[19], size, U, R; uniform int count, mode; uniform float e, len, side, width, dens, px;
out float T, S, tone, fade;
vec2 at(int which, float t){
  float f = clamp(t, 0., .9999) * float(count - 1); int i = int(f);
  return which == 0 ? mix(A[i], A[i + 1], fract(f)) : mix(B[i], B[i + 1], fract(f));
}
vec2 bez(float t){ float u = 1. - t; return u*u*u*A[0] + 3.*u*u*t*A[1] + 3.*u*t*t*A[2] + t*t*t*A[3]; }
void main(){
  vec2 a, b, c; float w = width; fade = 1.;
  if (mode == 0) { // beard
    float v = clamp(pow(r.y, .8) + (r5 - .5) * .16, 0., 1.), chin = exp(-pow((r.x - .5) / .2, 2.));
    a = mix(at(0, r.x), at(1, r.x), v);
    float clump = sin(r.x * 70. + v * 5.) * .22, lean = (r.x - .5) * -.7 + (r.w - .5) * .5 + clump * (.3 + len);
    float l = e * (.035 + len * (.1 + .62 * chin * v) * (.5 + .65 * r.z));
    vec2 d = -U + R * lean;
    b = a + d * l * .55 + R * (r5 - .5) * l * .35; c = a + d * l - R * clump * l * .25;
    fade = smoothstep(0., .34, v) * smoothstep(0., .09, r.x) * smoothstep(1., .91, r.x);
  } else if (mode == 1) { // mustache: follows a curve from the nose to the corner of the mouth
    float t0 = r.x * .84, t1 = min(1., t0 + .2 + r.z * .16), off = (r.y + r5 - 1.) * 1.15, tm = (t0 + t1) * .5;
    vec2 pts[3]; float ts[3] = float[3](t0, tm, t1);
    for (int i = 0; i < 3; i++) {
      vec2 p = bez(ts[i]), g = normalize(bez(min(1., ts[i] + .02)) - bez(max(0., ts[i] - .02)) + 1e-5);
      float th = len * pow(sin(3.14159 * min(1., .17 + ts[i] * .83)), .8);
      pts[i] = p + vec2(-g.y, g.x) * (off * th + (i == 1 ? (r.w - .5) * e * .022 : i == 2 ? side * r.w * e * .02 : 0.));
    }
    a = pts[0]; b = pts[1] * 2. - (pts[0] + pts[2]) * .5; c = pts[2];
  } else if (mode == 2) { // eyebrows: from the nose to the temple
    float f = .03 + r.x * .92; vec2 up = at(0, f), low = at(1, f); float t = .22 + r.y * .74;
    a = mix(up, low, t); vec2 d = normalize(at(0, max(0., f - .14)) - at(0, min(1., f + .02)) + 1e-5);
    float inner = smoothstep(.72, 1., f), l = e * (.055 + .035 * r.z) * mix(1., .8, inner);
    d = normalize(mix(d, U, inner * .65 + (t - .4) * .5)); b = a + d * l * .5 + U * l * .12; c = a + d * l;
    fade = smoothstep(1., .85, f) * (.65 + .35 * r5);
  } else { // eyelashes
    float f = .1 + .9 * (floor(r.x * 34.) + r.y * .5) / 34.; a = at(0, f);
    float l = e * len * (.03 + .045 * f) * (.8 + .35 * r.z);
    vec2 d = normalize(U * (1. - .35 * f) + R * side * (f - .3) * 1.25);
    b = a + d * l * .5 + R * side * l * .1; c = a + d * l * .85 + U * l * .22; fade = .95;
  }
  float t = q.y, s = 1. - t; vec2 p = s*s*a + 2.*s*t*b + t*t*c, g = normalize(2.*s*(b - a) + 2.*t*(c - b) + 1e-5);
  float want = w * (.65 + .7 * r.w) * (1. - .85 * t), real = max(want, .55);
  fade *= min(1., want / real) * step(r5 * .999, dens);
  p += vec2(-g.y, g.x) * q.x * real * .5 * step(.001, fade);
  T = t; S = q.x; tone = r.z;
  gl_Position = vec4(p.x / size.x * 2. - 1., 1. - p.y / size.y * 2., 0., 1.);
}`;
const HAIR_FRAG = `#version 300 es
precision highp float; in float T, S, tone, fade; out vec4 o; uniform vec3 color, light; uniform float alpha, gloss;
void main(){
  vec3 c = color * (.42 + .75 * tone) * (.72 + .38 * T);
  c += (color * .7 + .1) * gloss * exp(-pow((T - .42) / .2, 2.)) * (.25 + .75 * tone); // the band of light on hair
  float a = alpha * fade * (1. - T * T * .55);
  o = vec4(c * (.55 + .45 * light) * a, a);
}`;

const KIND = { plain: 0, felt: 1, knit: 2, ribbon: 3, glass: 4, gem: 5, skull: 6 };
const HAIRS = 7000;
const linear = (hex) => (Array.isArray(hex) ? hex : [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))).map((v) => v / 255);

class Scene {
  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.width = this.canvas.height = 16;
    const gl = (this.gl = this.canvas.getContext("webgl2", { alpha: true, antialias: true, depth: true, preserveDrawingBuffer: true, powerPreference: "high-performance" }));
    if (!gl) throw new Error("WebGL 2 is not available in this browser.");
    this.mesh = this.program(MESH_VERT, MESH_FRAG);
    this.hair = this.program(HAIR_VERT, HAIR_FRAG);
    this.meshes = new Map();
    this.light = [1, 1, 1];

    // one strand, repeated for every hair
    const strand = [];
    for (let i = 0; i <= 5; i++) strand.push(-1, i / 5, 1, i / 5);
    const rnd = new Float32Array(HAIRS * 5).map(() => Math.random());
    this.hairShape = gl.createVertexArray();
    gl.bindVertexArray(this.hairShape);
    this.buffer(new Float32Array(strand));
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.buffer(rnd);
    for (const [at, n, off] of [[1, 4, 0], [2, 1, 16]]) {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, n, gl.FLOAT, false, 20, off);
      gl.vertexAttribDivisor(at, 1);
    }
    gl.bindVertexArray(null);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthFunc(gl.LEQUAL);
  }

  program(vert, frag) {
    const gl = this.gl;
    const p = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, code);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const at = {};
    return { p, loc: (n) => (n in at ? at[n] : (at[n] = gl.getUniformLocation(p, n))) };
  }

  buffer(data, target = this.gl.ARRAY_BUFFER) {
    const gl = this.gl;
    gl.bindBuffer(target, gl.createBuffer());
    gl.bufferData(target, data, gl.STATIC_DRAW);
  }

  /** The 3D shape called "name", built once */
  shape(name, build) {
    let m = this.meshes.get(name);
    if (!m) {
      const gl = this.gl;
      const { data, index } = build();
      m = { vao: gl.createVertexArray(), n: index.length };
      gl.bindVertexArray(m.vao);
      this.buffer(new Float32Array(data));
      for (const [at, n, off] of [[0, 3, 0], [1, 3, 12], [2, 2, 24]]) {
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, n, gl.FLOAT, false, 32, off);
      }
      this.buffer(new Uint32Array(index), gl.ELEMENT_ARRAY_BUFFER);
      gl.bindVertexArray(null);
      this.meshes.set(name, m);
    }
    return m;
  }

  begin(w, h) {
    const gl = this.gl;
    const c = this.canvas;
    // the canvas only grows: small thumbnails use a corner of it
    if (c.width < w || c.height < h) {
      c.width = Math.max(c.width, w);
      c.height = Math.max(c.height, h);
    }
    this.w = w;
    this.h = h;
    gl.viewport(0, c.height - h, w, h);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, c.height - h, w, h);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  end(ctx) {
    ctx.drawImage(this.canvas, 0, 0, this.w, this.h, 0, 0, this.w, this.h);
  }

  /** items: [{shape: [name, build], offset, scale, kind, color, metal, rough, inside, opacity}], cut: the skull hides nothing above this height */
  objects(head, items, cut = 9, back = -9) {
    const gl = this.gl;
    const { p, loc } = this.mesh;
    gl.useProgram(p);
    gl.enable(gl.DEPTH_TEST);
    gl.uniformMatrix3fv(loc("axes"), false, [...head.R, ...head.U, ...head.F]);
    gl.uniform3fv(loc("origin"), head.O);
    gl.uniform1f(loc("e"), head.e);
    gl.uniform2f(loc("size"), this.w, this.h);
    gl.uniform3fv(loc("light"), this.light);
    gl.uniform1f(loc("cut"), cut);
    gl.uniform1f(loc("back"), back);
    const all = [{ shape: ["skull", () => ellipsoid([0, 0.1, -0.86], [0.75, 1.18, 0.95], 40, 24)], kind: "skull" }, ...items];
    for (const o of all) {
      const m = this.shape(...o.shape);
      gl.uniform3fv(loc("offset"), o.offset || [0, 0, 0]);
      gl.uniform1f(loc("scale"), o.scale ?? 1);
      gl.uniform1i(loc("kind"), KIND[o.kind || "plain"]);
      gl.uniform3fv(loc("color"), linear(o.color || [0, 0, 0]));
      gl.uniform1f(loc("metal"), o.metal ?? 0);
      gl.uniform1f(loc("rough"), o.rough ?? 0.5);
      gl.uniform1f(loc("inside"), o.inside ?? 1);
      gl.uniform1f(loc("opacity"), o.opacity ?? 1);
      gl.colorMask(o.kind !== "skull", o.kind !== "skull", o.kind !== "skull", o.kind !== "skull");
      gl.depthMask(o.kind !== "glass");
      gl.bindVertexArray(m.vao);
      gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0);
    }
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }

  /** mode: 0 beard, 1 mustache, 2 eyebrows, 3 eyelashes. A, B: guide points in pixels */
  strands(head, { mode, A, B = A, n, color, width, len = 1, side = 1, alpha = 0.9, gloss = 0.25, density = 1 }) {
    const gl = this.gl;
    const { p, loc } = this.hair;
    gl.useProgram(p);
    gl.disable(gl.DEPTH_TEST);
    gl.uniform2f(loc("size"), this.w, this.h);
    gl.uniform2fv(loc("A"), new Float32Array(A.flat()));
    gl.uniform2fv(loc("B"), new Float32Array(B.flat()));
    gl.uniform1i(loc("count"), A.length);
    gl.uniform1i(loc("mode"), mode);
    gl.uniform2f(loc("U"), head.U[0], head.U[1]);
    gl.uniform2f(loc("R"), head.R[0], head.R[1]);
    for (const [k, v] of Object.entries({ e: head.e, len, side, width: width * head.e, alpha, gloss, dens: density })) gl.uniform1f(loc(k), v);
    gl.uniform3fv(loc("color"), linear(color));
    gl.uniform3fv(loc("light"), this.light);
    gl.bindVertexArray(this.hairShape);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 12, Math.min(HAIRS, n));
    gl.bindVertexArray(null);
  }
}

let shared = null;
export const scene = () => (shared ??= new Scene());

// ------------------------------------------------------------------ shapes
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const l = Math.hypot(...a);
  return l > 1e-9 ? a.map((v) => v / l) : null;
};

export function merge(...parts) {
  const data = [];
  const index = [];
  for (const m of parts) {
    const base = data.length / 8;
    for (const v of m.data) data.push(v);
    for (const i of m.index) index.push(i + base);
  }
  return { data, index };
}

/** Surface f(u, v) -> [x, y, z], u and v from 0 to 1. out(p): a direction that points outside. tex: texture scale. */
export function surface(nu, nv, f, { out = (p) => p, tex = [1, 1] } = {}) {
  const data = [];
  const index = [];
  const h = 1e-3;
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const [u, v] = [i / nu, j / nv];
      const p = f(u, v);
      const v0 = Math.max(0, v - h);
      const v1 = Math.min(1, v + h);
      const o = out(p, u, v);
      let n = unit(cross(sub(f(u + h, v), f(u - h, v)), sub(f(u, v1), f(u, v0)))) || unit(o);
      if (n[0] * o[0] + n[1] * o[1] + n[2] * o[2] < 0) n = n.map((x) => -x);
      data.push(...p, ...n, u * tex[0], v * tex[1]);
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      index.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1);
    }
  }
  return { data, index };
}

export const ellipsoid = (c, r, nu = 16, nv = 10) =>
  surface(nu, nv, (u, v) => {
    const [a, b] = [u * Math.PI * 2, (v - 0.5) * Math.PI];
    return [c[0] + r[0] * Math.cos(b) * Math.cos(a), c[1] + r[1] * Math.sin(b), c[2] + r[2] * Math.cos(b) * Math.sin(a)];
  }, { out: (p) => sub(p, c) });

/** A bar that follows a path. section(t) -> [half width, half depth]; square: 2 is round, 4 has soft corners. face: direction of the depth. */
export function tube(path, section, { closed = false, square = 2, face = [0, 0, 1], sides = 14 } = {}) {
  const data = [];
  const index = [];
  const n = path.length;
  const rows = closed ? n + 1 : n;
  const pw = (v, k) => Math.sign(v) * Math.abs(v) ** k;
  for (let i = 0; i < rows; i++) {
    const p = path[i % n];
    const a = closed ? path[(i - 1 + n) % n] : path[Math.max(0, i - 1)];
    const b = closed ? path[(i + 1) % n] : path[Math.min(n - 1, i + 1)];
    const T = unit(sub(b, a));
    const W = unit(cross(T, face)) || [1, 0, 0];
    const D = cross(W, T);
    const t = closed ? (i % n) / n : i / (n - 1);
    const [w, d] = section(t, W).map((v) => Math.max(1e-4, v));
    for (let s = 0; s <= sides; s++) {
      const th = (s / sides) * Math.PI * 2;
      const [c, k] = [Math.cos(th), Math.sin(th)];
      const x = w * pw(c, 2 / square);
      const y = d * pw(k, 2 / square);
      const nx = pw(c, 2 - 2 / square) / w;
      const ny = pw(k, 2 - 2 / square) / d;
      const N = unit([0, 1, 2].map((q) => W[q] * nx + D[q] * ny)) || W;
      data.push(...[0, 1, 2].map((q) => p[q] + W[q] * x + D[q] * y), ...N, t * 40, s / sides);
    }
  }
  for (let i = 0; i < rows - 1; i++) {
    for (let s = 0; s < sides; s++) {
      const a = i * (sides + 1) + s;
      index.push(a, a + 1, a + sides + 1, a + 1, a + sides + 2, a + sides + 1);
    }
  }
  return { data, index };
}
