// The picture of the opening screen, drawn with WebGL: a picture of a 3D camera (made by
// tools/camera_render.py), with some depth
// when the view moves, and glass filters in 3D that slide in front of its lens.
// (0, 0) is the center of the lens, z goes toward the viewer. A filter has a radius of 0.57.

// where the lens is in assets/camera.jpg, in pixels, and how many pixels make 1 unit
const PHOTO = { width: 2400, height: 1714, lens: [1647, 973], unit: 529 };
/** The place of a filter on the lens: it looks a bit to the right, and down */
export const SEAT = { z: 0.55, turn: 0.47, tip: 0.192 };

const HASH = `
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`;

const PHOTO_VERT = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., .9999, 1.); }`;
const PHOTO_FRAG = `#version 300 es
precision highp float; out vec4 o;
uniform sampler2D photo; uniform vec2 size, middle, lens, photoSize, tilt; uniform float unit, photoUnit, seat;
${HASH}
float away(vec2 p, vec2 a, vec2 b){ return length(max(max(a - p, p - b), 0.)); } // distance to a box
// how near each part of the photo is: the wall, the body, then the lens
float depth(vec2 p){
  float d = mix(-.15, -1., smoothstep(0., .8, away(p, vec2(-2.4, -.8), vec2(.45, 1.3))));
  return mix(${SEAT.z.toFixed(2)}, d, smoothstep(.5, 1.25, length(p * vec2(1.08, 1.)))); }
void main(){
  vec2 q = (gl_FragCoord.xy - (middle * .5 + .5) * size) / unit, p = q;
  // near things move more than far ones when the view turns
  for (int i = 0; i < 4; i++) p = q - tilt * depth(p);
  vec2 uv = (lens + vec2(p.x, -p.y) * photoUnit) / photoSize;
  vec3 c = texture(photo, uv, -.6).rgb;
  // behind a filter, the reflections of the lens take its color
  float glass = smoothstep(.5, .43, length(p * vec2(1.14, 1.))), l = dot(c, vec3(.35, .5, .15));
  c = mix(c, vec3(l) * 1.35 + .015, glass * seat);
  // the picture melts into the page
  float edge = smoothstep(.5, .05, away(p, vec2(-2.45, -.85), vec2(.5, 1.33))) * smoothstep(1.62, 1.34, p.y);
  vec3 page = vec3(.039, .039, .043);
  c = max(c - .015, 0.) * 1.03 * edge; c += page * (1. - c);
  o = vec4(c + (hash(gl_FragCoord.xy) - .5) / 200., 1.);
}`;

const VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec2 t;
uniform mat3 turn, spin; uniform vec3 offset; uniform float scale, zoom, dist; uniform vec2 size, middle;
out vec3 P, N, L; out vec2 uv;
void main(){
  L = p; uv = t; P = turn * (spin * p * scale + offset); N = turn * spin * n;
  float w = dist - P.z; vec2 q = zoom * P.xy / w * 2. / size + middle; // zoom in pixels
  gl_Position = vec4(q * w, (w - dist) * .12 * w, w);
}`;
const FRAG = `#version 300 es
precision highp float;
in vec3 P, N, L; in vec2 uv; out vec4 o;
uniform mat3 turn; uniform int kind; uniform vec3 color, tint, glow; uniform float rough, teeth, alpha, dist;
const int METAL = 0, RIBS = 1, TINT = 2, SHINE = 3;
float box(vec3 r, vec3 d, vec2 h, float b){
  vec3 a = normalize(cross(vec3(0, 1, 0), d)), c = cross(d, a); float z = dot(r, d); if (z <= 0.) return 0.;
  vec2 q = abs(vec2(dot(r, a), dot(r, c)) / z) - h, s = smoothstep(vec2(b), vec2(-b), q); return s.x * s.y; }
// what metal and glass reflect: a black studio with a window, a strip behind and a light above
vec3 studio(vec3 r, float g){
  float b = .025 + g * .8, k = 1. / (1. + g * 2.2);
  vec3 c = mix(vec3(.008), vec3(.085, .085, .092), smoothstep(-.3 - g, .9, r.y));
  c += vec3(2.7, 2.6, 2.5) * k * box(r, normalize(vec3(-.7, .5, .55)), vec2(.34, .42), b);
  c += (vec3(1.4) + 1.4 * glow) * k * box(r, normalize(vec3(.93, .22, -.05)), vec2(.2, 1.1), b);
  c += vec3(1.9) * k * box(r, normalize(vec3(.1, .97, -.12)), vec2(1.3, .22), b);
  return c; }
vec3 bump(vec3 n, float h, float k){
  vec3 dx = dFdx(P), dy = dFdy(P), a = cross(dy, n), b = cross(n, dx); float d = dot(dx, a);
  return normalize(abs(d) * n - k * sign(d) * (dFdx(h) * a + dFdy(h) * b) + 1e-9 * n); }
void main(){
  if (kind == TINT) { o = vec4(mix(vec3(1.), tint, alpha), 1.); return; }
  vec3 V = normalize(vec3(0., 0., dist) - P), n = normalize(N); if (dot(n, V) < 0.) n = -n;
  if (kind == SHINE) {
    float d = length(L.xy) / .6, f = pow(1. - max(dot(n, V), 0.), 4.), edge = smoothstep(.8, 1., d);
    vec3 c = studio(reflect(-V, normalize(n + turn * vec3(L.xy * .32, 0.))), .015) * (.05 + .5 * f) + tint * edge * .16;
    // colored light that travels through the glass
    c += tint * alpha * (.09 + .3 * pow(clamp(.5 + .5 * dot(L.xy / .6, normalize(vec2(.6, .8))), 0., 1.), 2.2) + .1 * edge);
    c += vec3(.85, .92, 1.) * .075 * smoothstep(.012, -.012, abs(dot(L.xy, normalize(vec2(1., -.62))) + .16) - .07) * smoothstep(1., .6, d);
    o = vec4(c, 0.); return;
  }
  vec3 base = pow(color, vec3(2.2)); float cave = 1.;
  if (kind == RIBS) {
    float x = uv.x * teeth, keep = 1. - smoothstep(.25, .8, fwidth(x)), h = smoothstep(.12, .38, abs(fract(x) - .5));
    base *= mix(.75, .35 + .7 * h, keep); cave = mix(.8, .45 + .55 * h, keep); n = bump(n, h, .012 * keep);
  }
  float v = max(dot(n, V), 0.);
  vec3 c = base * (vec3(1.55, 1.48, 1.4) * max(dot(n, normalize(vec3(-.55, .75, .62))), 0.) + mix(vec3(.05), vec3(.2), n.y * .5 + .5));
  c += studio(reflect(-V, n), rough) * (.04 + (.96 - rough) * pow(1. - v, 5.)) * (1. - rough * .6);
  c = c * cave + (vec3(.25) + glow * .5) * pow(1. - v, 3.5) * .28 * cave;
  o = vec4(pow(c / (1. + max(vec3(0.), c - .7) * .6), vec3(1. / 2.2)), 1.);
}`;

const KIND = { metal: 0, ribs: 1, tint: 2, shine: 3 };

/** Turn a profile [[radius, z], ...] around the z axis */
function lathe(profile, { end = false, n = 144 } = {}) {
  const data = [];
  const index = [];
  const dirs = profile.slice(1).map(([r, z], i) => {
    const [dr, dz] = [r - profile[i][0], z - profile[i][1]];
    const l = Math.hypot(dr, dz) || 1;
    return [dz / l, -dr / l];
  });
  // smooth between two parts of the profile, unless the corner is sharp
  const soft = (a, b) => {
    if (!b || a[0] * b[0] + a[1] * b[1] < 0.6) return a;
    const l = Math.hypot(a[0] + b[0], a[1] + b[1]);
    return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
  };
  dirs.forEach((d, k) => {
    const base = data.length / 8;
    for (const [j, [nr, nz]] of [[k, soft(d, dirs[k - 1])], [k + 1, soft(d, dirs[k + 1])]]) {
      const [r, z] = profile[j];
      for (let i = 0; i <= n; i++) {
        const [c, s] = [Math.cos((i / n) * Math.PI * 2), Math.sin((i / n) * Math.PI * 2)];
        data.push(c * r, s * r, z, c * nr, s * nr, nz, i / n, j);
      }
    }
    for (let i = 0; i < n; i++) index.push(base + i, base + i + 1, base + n + 1 + i, base + i + 1, base + n + 2 + i, base + n + 1 + i);
  });
  if (end) {
    const base = data.length / 8;
    const [r, z] = profile[profile.length - 1];
    data.push(0, 0, z, 0, 0, 1, 0, 0);
    for (let i = 0; i <= n; i++) data.push(Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r, z, 0, 0, 1, 0, 0);
    for (let i = 1; i <= n; i++) index.push(base, base + i, base + i + 1);
  }
  return { data, index };
}
const BLACK = [0.105, 0.105, 0.11];
/** One screw-in filter, centered on 0 */
const RING = () => [
  { ...lathe([[0.6, -0.065], [0.655, -0.065], [0.665, -0.055]]), color: BLACK, rough: 0.28 },
  { ...lathe([[0.665, -0.055], [0.665, 0.04]]), color: BLACK, rough: 0.3, kind: "ribs", teeth: 120 },
  { ...lathe([[0.665, 0.04], [0.655, 0.055], [0.61, 0.055], [0.6, 0.045], [0.6, -0.065]]), color: BLACK, rough: 0.22 },
];

const mul = (a, b) => [0, 1, 2].flatMap((c) => [0, 1, 2].map((r) => a[r] * b[c * 3] + a[r + 3] * b[c * 3 + 1] + a[r + 6] * b[c * 3 + 2]));
const rotY = (a) => [Math.cos(a), 0, -Math.sin(a), 0, 1, 0, Math.sin(a), 0, Math.cos(a)];
const rotX = (a) => [1, 0, 0, 0, Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a)];

export class OpeningScene {
  /** image: the loaded photo */
  constructor(canvas, image) {
    this.canvas = canvas;
    const gl = (this.gl = canvas.getContext("webgl2", { alpha: false, antialias: true, powerPreference: "high-performance" }));
    if (!gl) throw new Error("WebGL 2 is not available");
    this.back = this.program(PHOTO_VERT, PHOTO_FRAG);
    this.main = this.program(VERT, FRAG);
    const load = (m) => ({ ...m, ...this.mesh(m) });
    this.ring = RING().map(load);
    this.glass = load(lathe([[0.602, 0], [0.6, 0]], { end: true, n: 96 }));
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
  }

  program(v, f) {
    const gl = this.gl;
    const p = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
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

  mesh({ data, index }) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    for (const [at, n, off] of [[0, 3, 0], [1, 3, 12], [2, 2, 24]]) {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, n, gl.FLOAT, false, 32, off);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(index), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, n: index.length };
  }

  item(m, f, kind = m.kind || "metal", alpha = 1) {
    const { gl } = this;
    const { loc } = this.main;
    gl.uniform3fv(loc("offset"), f.offset);
    gl.uniformMatrix3fv(loc("spin"), false, mul(rotX(SEAT.tip), rotY(f.turn)));
    gl.uniform1f(loc("scale"), f.scale);
    gl.uniform1i(loc("kind"), KIND[kind]);
    gl.uniform3fv(loc("color"), m.color || BLACK);
    gl.uniform1f(loc("rough"), m.rough ?? 0.3);
    gl.uniform1f(loc("teeth"), m.teeth ?? 1);
    gl.uniform3fv(loc("tint"), f.tint);
    gl.uniform1f(loc("alpha"), alpha);
    gl.bindVertexArray(m.vao);
    gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0);
  }

  /**
   * w, h: canvas pixels. unit: pixels for 1 unit. middle: the lens on the canvas, -1..1. tint: color of the light.
   * seat: 1 when a filter is on the lens.
   * filters: [{offset, turn, scale, tint, light: how much the glass glows}]
   */
  draw({ w, h, unit, middle, yaw, pitch, filters, tint, seat }) {
    const { gl, canvas } = this;
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const back = this.back.loc;
    gl.useProgram(this.back.p);
    gl.uniform2f(back("size"), w, h);
    gl.uniform2fv(back("middle"), middle);
    gl.uniform2fv(back("lens"), PHOTO.lens);
    gl.uniform2f(back("photoSize"), PHOTO.width, PHOTO.height);
    gl.uniform1f(back("photoUnit"), PHOTO.unit);
    gl.uniform2f(back("tilt"), Math.sin(yaw), -Math.sin(pitch));
    gl.uniform1f(back("unit"), unit);
    gl.uniform1f(back("seat"), seat);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);

    const dist = 9;
    const { p, loc } = this.main;
    gl.useProgram(p);
    gl.uniformMatrix3fv(loc("turn"), false, mul(rotX(pitch), rotY(yaw)));
    gl.uniform1f(loc("zoom"), unit * dist);
    gl.uniform1f(loc("dist"), dist);
    gl.uniform2f(loc("size"), w, h);
    gl.uniform2fv(loc("middle"), middle);
    gl.uniform3fv(loc("glow"), tint);
    for (const f of filters) for (const m of this.ring) this.item(m, f);
    // the glass, far to near: it colors what is behind, then adds its own light
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    for (const f of [...filters].sort((a, b) => a.offset[2] - b.offset[2])) {
      gl.blendFunc(gl.DST_COLOR, gl.ZERO);
      this.item(this.glass, f, "tint");
      gl.blendFunc(gl.ONE, gl.ONE);
      this.item(this.glass, f, "shine", f.light);
    }
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }

  free() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
