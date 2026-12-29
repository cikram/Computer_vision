// WebGL effects: face warping, color grading and Canny edges.

const VERT = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;

const HEAD = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D tex; uniform vec2 size;
`;

// Each warp is an ellipse (center, radii). "effect.x" enlarges (>0) or shrinks (<0), "effect.yz" pushes pixels.
const WARP = HEAD + `
const int MAX = 24; uniform int count; uniform vec4 area[MAX]; uniform vec3 effect[MAX];
void main(){
  vec2 p = vec2(uv.x, 1. - uv.y) * size;
  for (int i = 0; i < count; i++) {
    vec2 d = p - area[i].xy; float r = length(d / area[i].zw);
    if (r < 1.) {
      float f = (1. - r * r); f *= f;
      p = area[i].xy + d * (1. - effect[i].x * f) - effect[i].yz * f;
    }
  }
  vec2 q = p / size; o = vec4(texture(tex, vec2(q.x, 1. - q.y)).rgb, 1.);
}`;

const GRADE = HEAD + `
uniform float intensity, contrast, saturation, temperature, fade, grain, vignette, sepia, split, seed;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main(){
  vec3 src = texture(tex, uv).rgb, c = src;
  float l = dot(c, vec3(.299, .587, .114));
  c = mix(vec3(l), c, saturation);
  c = mix(c, vec3(l) * vec3(1.12, .96, .74) + vec3(.035, .012, 0.), sepia);
  c += temperature * vec3(.13, .025, -.13) * (.35 + l);
  c = (c - .5) * contrast + .5;
  l = clamp(dot(c, vec3(.299, .587, .114)), 0., 1.);
  c += split * mix(vec3(-.07, .015, .08), vec3(.10, .03, -.07), smoothstep(.2, .8, l));
  c = mix(c, c * .82 + vec3(.13, .115, .12), fade);
  vec2 v = (uv - .5) * vec2(min(size.x / size.y, 1.4), 1.);
  c *= 1. - vignette * smoothstep(.28, .85, length(v));
  c += (hash(floor(uv * size / 1.5) + seed) - .5) * grain * .32;
  o = vec4(mix(src, clamp(c, 0., 1.), intensity), 1.);
}`;

// Canny, step 1 (twice): separable Gaussian blur on gray
const BLUR = HEAD + `
uniform vec2 dir; uniform float sigma; uniform bool first;
float g(vec2 q){ vec4 t = texture(tex, q); return first ? dot(t.rgb, vec3(.299, .587, .114)) : t.r + t.g / 255.; }
void main(){
  float s = 0., w = 0.;
  for (int i = -6; i <= 6; i++) { float k = exp(-float(i * i) / (2. * sigma * sigma)); s += k * g(uv + dir * float(i) / size); w += k; }
  s = clamp(s / w, 0., 1.) * 255.; o = vec4(floor(s) / 255., fract(s), 0., 1.);
}`;

// Canny, step 2: Sobel gradient (length on 16 bits, direction as 0, 45, 90 or 135 degrees)
const SOBEL = HEAD + `
float g(int x, int y){ vec4 t = texture(tex, uv + vec2(x, y) / size); return t.r * 255. + t.g; }
void main(){
  float a = g(-1,1), b = g(0,1), c = g(1,1), d = g(-1,0), f = g(1,0), h = g(-1,-1), i = g(0,-1), j = g(1,-1);
  float gx = (c + 2. * f + j) - (a + 2. * d + h), gy = (a + 2. * b + c) - (h + 2. * i + j);
  float m = min(length(vec2(gx, gy)), 1443.) / 1443. * 65535.;
  float an = mod(degrees(atan(gy, gx)) + 180. + 22.5, 180.);
  o = vec4(floor(m / 256.) / 255., mod(floor(m), 256.) / 255., floor(an / 45.) / 3., 1.);
}`;

// Canny, step 3: non-maximum suppression, two thresholds, and one step of hysteresis
const EDGES = HEAD + `
uniform sampler2D photo; uniform float low, high, intensity; uniform int look; uniform vec3 tint;
vec3 t(vec2 p){ return texture(tex, p).rgb; }
float mag(vec3 c){ return (floor(c.r * 255. + .5) * 256. + floor(c.g * 255. + .5)) / 65535. * 1443.; }
float peak(vec2 p){
  vec3 c = t(p); float m = mag(c); int a = int(c.b * 3. + .5);
  vec2 d = a == 0 ? vec2(1, 0) : a == 1 ? vec2(1, 1) : a == 2 ? vec2(0, 1) : vec2(-1, 1);
  d /= size; return m >= mag(t(p + d)) && m > mag(t(p - d)) ? m : 0.;
}
void main(){
  float m = peak(uv), e = 0.;
  if (m >= high) e = 1.;
  else if (m >= low) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) if (peak(uv + vec2(x, y) / size) >= high) e = 1.;
  vec3 src = texture(photo, uv).rgb;
  vec3 c = look == 0 ? vec3(e) : look == 1 ? vec3(1. - e) * vec3(.97, .96, .94) : mix(src * .22, tint, e);
  o = vec4(mix(src, c, intensity), 1.);
}`;

// Skin smoothing: average only with neighbors of a similar color, so eyes, lips and hair stay sharp
const SMOOTH = HEAD + `
uniform int count; uniform vec4 face[4]; uniform vec2 up[4]; uniform float amount;
void main(){
  vec4 src = texture(tex, uv); o = src;
  vec2 p = vec2(uv.x, 1. - uv.y) * size; float m = 0., e = 1.;
  for (int i = 0; i < count; i++) {
    vec2 d = p - face[i].xy, u = up[i]; vec2 q = vec2(dot(d, vec2(-u.y, u.x)), dot(d, u)) / face[i].zw;
    float k = smoothstep(1., .72, length(q)); if (k > m) { m = k; e = face[i].z; }
  }
  if (m <= 0.) return;
  vec3 sum = src.rgb; float w = 1., step_ = e * .017;
  for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
    if (x == 0 && y == 0) continue;
    vec3 c = texture(tex, uv + vec2(x, y) * step_ / size).rgb, d = c - src.rgb;
    float k = exp(-dot(d, d) * 260. - float(x * x + y * y) * .09); sum += c * k; w += k;
  }
  vec3 soft = sum / w;
  // skin tones only, and keep a little of the natural texture
  float skin = smoothstep(.0, .09, src.r - src.b) * smoothstep(.16, .3, src.r);
  o = vec4(mix(src.rgb, soft + (src.rgb - soft) * .22, m * skin * amount), 1.);
}`;

// Cut a person out. The mask is small: each pixel takes the mask values of neighbors with the same color, so the edge follows the picture.
const CUTOUT = HEAD + `
uniform sampler2D mask; uniform vec4 view; uniform vec2 texel;
void main(){
  vec3 c = texture(tex, uv).rgb; vec2 q = vec2(view.x + uv.x * view.z, 1. - (view.y + (1. - uv.y) * view.w));
  float s = 0., w = 0., near = texture(mask, q).a;
  for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
    vec2 d = vec2(x, y) * texel * .8; vec2 at = uv + d / view.zw;
    vec3 k = texture(tex, at).rgb - c;
    float g = exp(-dot(k, k) * 90. - float(x * x + y * y) * .1);
    s += texture(mask, q + d).a * g; w += g;
  }
  float a = near < .001 && s < .001 ? 0. : smoothstep(.22, .72, s / w);
  o = vec4(c * a, a);
}`;

export class GLFx {
  constructor() {
    this.canvas = document.createElement("canvas");
    const gl = (this.gl = this.canvas.getContext("webgl2", {
      alpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance",
    }));
    if (!gl) throw new Error("WebGL 2 is not available in this browser.");
    this.programs = {};
    for (const [name, frag] of Object.entries({ warp: WARP, grade: GRADE, blur: BLUR, sobel: SOBEL, edges: EDGES, smooth: SMOOTH, cutout: CUTOUT })) {
      this.programs[name] = this.build(frag);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.source = this.texture(gl.LINEAR);
    this.mask = this.texture(gl.LINEAR);
    this.targets = [this.target(), this.target()];
  }

  build(frag) {
    const gl = this.gl;
    const program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, code);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
    }
    gl.bindAttribLocation(program, 0, "p");
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    const at = {};
    return { program, loc: (n) => (n in at ? at[n] : (at[n] = gl.getUniformLocation(program, n))) };
  }

  texture(filter) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }

  target() {
    const gl = this.gl;
    const texture = this.texture(gl.NEAREST);
    return { texture, fbo: gl.createFramebuffer(), w: 0, h: 0 };
  }

  upload(image, w, h) {
    const gl = this.gl;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.source);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    this.w = w;
    this.h = h;
  }

  use(name, texture, target = null) {
    const gl = this.gl;
    const { program, loc } = this.programs[name];
    if (target && (target.w !== this.w || target.h !== this.h)) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, target.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.w, this.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
      target.w = this.w;
      target.h = this.h;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(loc("tex"), 0);
    gl.uniform2f(loc("size"), this.w, this.h);
    return loc;
  }

  draw() {
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  /** faces: [{x, y, rx, ry, up}] in pixels */
  smooth(image, w, h, faces, amount) {
    const gl = this.gl;
    const list = faces.slice(-4); // the closest ones
    this.upload(image, w, h);
    const loc = this.use("smooth", this.source);
    gl.uniform1i(loc("count"), list.length);
    gl.uniform4fv(loc("face"), new Float32Array(list.flatMap((f) => [f.x, f.y, f.rx, f.ry])));
    gl.uniform2fv(loc("up"), new Float32Array(list.flatMap((f) => f.up)));
    gl.uniform1f(loc("amount"), amount);
    this.draw();
    return this.canvas;
  }

  /** The person alone, on a transparent canvas. view: part of the mask to use, from 0 to 1 */
  cutout(image, w, h, mask, view) {
    const gl = this.gl;
    this.upload(image, w, h);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.mask);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask);
    const loc = this.use("cutout", this.source);
    gl.uniform1i(loc("mask"), 1);
    gl.uniform4f(loc("view"), view.x, view.y, view.w, view.h);
    gl.uniform2f(loc("texel"), 1 / mask.width, 1 / mask.height);
    this.draw();
    return this.canvas;
  }

  /** warps: [{x, y, rx, ry, zoom, dx, dy}] in pixels */
  warp(image, w, h, warps) {
    const gl = this.gl;
    const list = warps.slice(0, 24);
    this.upload(image, w, h);
    const loc = this.use("warp", this.source);
    gl.uniform1i(loc("count"), list.length);
    gl.uniform4fv(loc("area"), new Float32Array(list.flatMap((a) => [a.x, a.y, a.rx, a.ry])));
    gl.uniform3fv(loc("effect"), new Float32Array(list.flatMap((a) => [a.zoom || 0, a.dx || 0, a.dy || 0])));
    this.draw();
    return this.canvas;
  }

  grade(image, w, h, options) {
    const gl = this.gl;
    const o = {
      intensity: 1, contrast: 1, saturation: 1, temperature: 0, fade: 0, grain: 0, vignette: 0, sepia: 0, split: 0,
      seed: Math.floor(performance.now() / 60) % 97, ...options,
    };
    this.upload(image, w, h);
    const loc = this.use("grade", this.source);
    for (const [k, v] of Object.entries(o)) gl.uniform1f(loc(k), v);
    this.draw();
    return this.canvas;
  }

  /** Canny edge detector. look: 0 white on black, 1 black on white, 2 colored lines over the video */
  canny(image, w, h, { low, high, sigma, intensity, look, tint }) {
    const gl = this.gl;
    const [a, b] = this.targets;
    this.upload(image, w, h);
    let loc = this.use("blur", this.source, a);
    gl.uniform1f(loc("sigma"), sigma);
    gl.uniform2f(loc("dir"), 1, 0);
    gl.uniform1i(loc("first"), 1);
    this.draw();
    loc = this.use("blur", a.texture, b);
    gl.uniform1f(loc("sigma"), sigma);
    gl.uniform2f(loc("dir"), 0, 1);
    gl.uniform1i(loc("first"), 0);
    this.draw();
    this.use("sobel", b.texture, a);
    this.draw();
    loc = this.use("edges", a.texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.source);
    gl.uniform1i(loc("photo"), 1);
    gl.uniform1f(loc("low"), Math.min(low, high));
    gl.uniform1f(loc("high"), Math.max(low, high, 1));
    gl.uniform1f(loc("intensity"), intensity);
    gl.uniform1i(loc("look"), look);
    gl.uniform3fv(loc("tint"), tint);
    this.draw();
    return this.canvas;
  }
}
