// A small 3D model of the head, built from the face points, so accessories turn with it.
//
// Local axes: x to the right of the picture, y up the face, z out of the face.
// Unit: the distance between the outer corners of the eyes (about 9 cm).

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export class Head {
  /** points: Float32Array of x, y, z in canvas pixels */
  constructor(points) {
    this.points = points;
    const p = (i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
    const left = p(33);
    const right = p(263);
    const across = sub(right, left);
    this.e = Math.hypot(...across);
    this.R = unit(across);
    const up = sub(p(10), p(152));
    const k = dot(up, this.R);
    this.U = unit([up[0] - k * this.R[0], up[1] - k * this.R[1], up[2] - k * this.R[2]]);
    this.F = cross(this.R, this.U); // out of the face
    this.O = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2, (left[2] + right[2]) / 2];
  }

  /** Face point i as [x, y] in pixels */
  p(i) {
    return [this.points[i * 3], this.points[i * 3 + 1]];
  }

  /** Local 3D position to canvas [x, y, depth] */
  at(x, y, z = 0) {
    const { O, R, U, F, e } = this;
    return [
      O[0] + e * (x * R[0] + y * U[0] + z * F[0]),
      O[1] + e * (x * R[1] + y * U[1] + z * F[1]),
      O[2] + e * (x * R[2] + y * U[2] + z * F[2]),
    ];
  }

  /** Draw 2D shapes on a plane of the head. Then use local units, with y pointing down. */
  plane(ctx, x, y, z, turn = 0) {
    const { R, U, F, e } = this;
    const [ox, oy] = this.at(x, y, z);
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    ctx.setTransform(e * (c * R[0] + s * F[0]), e * (c * R[1] + s * F[1]), -e * U[0], -e * U[1], ox, oy);
  }
}
