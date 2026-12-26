// Small vector and quaternion helpers. Quaternions are [x, y, z, w]. Every function writes into `out`
// so the per-frame code creates no garbage.

export type Vec = Float64Array | Float32Array | number[];

export const clamp = (v: number, lo = 0, hi = 1) => (v < lo ? lo : Math.min(v, hi));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (lo: number, hi: number, v: number) => {
  const t = clamp((v - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
};
export const RAD = Math.PI / 180;

/** Distance between two points stored at index i and j of packed xyz arrays. */
export function dist3(a: Vec, i: number, b: Vec, j: number) {
  return Math.hypot(a[i * 3]! - b[j * 3]!, a[i * 3 + 1]! - b[j * 3 + 1]!, a[i * 3 + 2]! - b[j * 3 + 2]!);
}

export function qMul(out: Vec, a: Vec, b: Vec) {
  const ax = a[0]!;
  const ay = a[1]!;
  const az = a[2]!;
  const aw = a[3]!;
  const bx = b[0]!;
  const by = b[1]!;
  const bz = b[2]!;
  const bw = b[3]!;
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by - ax * bz + ay * bw + az * bx;
  out[2] = aw * bz + ax * by - ay * bx + az * bw;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}

export function qNormalize(q: Vec) {
  const n = 1 / (Math.hypot(q[0]!, q[1]!, q[2]!, q[3]!) || 1);
  for (let i = 0; i < 4; i++) q[i] = q[i]! * n;
  return q;
}

/** Rotation of |v| radians about v. */
export function qExp(out: Vec, x: number, y: number, z: number) {
  const a = Math.hypot(x, y, z);
  const s = a > 1e-9 ? Math.sin(a / 2) / a : 0.5;
  out[0] = x * s;
  out[1] = y * s;
  out[2] = z * s;
  out[3] = Math.cos(a / 2);
  return out;
}

/** The shortest rotation vector that turns `from` into `to`, in the parent frame. */
export function qDelta(out: Vec, from: Vec, to: Vec) {
  const x = -from[0]!;
  const y = -from[1]!;
  const z = -from[2]!;
  const w = from[3]!;
  let dx = to[3]! * x + to[0]! * w + to[1]! * z - to[2]! * y;
  let dy = to[3]! * y - to[0]! * z + to[1]! * w + to[2]! * x;
  let dz = to[3]! * z + to[0]! * y - to[1]! * x + to[2]! * w;
  let dw = to[3]! * w - to[0]! * x - to[1]! * y - to[2]! * z;
  if (dw < 0) {
    dx = -dx;
    dy = -dy;
    dz = -dz;
    dw = -dw;
  }
  const s = Math.hypot(dx, dy, dz);
  const k = s > 1e-9 ? (2 * Math.atan2(s, dw)) / s : 2;
  out[0] = dx * k;
  out[1] = dy * k;
  out[2] = dz * k;
  return out;
}

/** Row-major 3x3 matrix to quaternion. */
export function qFromMat(out: Vec, m: Vec, o = 0) {
  const a = m[o]!;
  const e = m[o + 4]!;
  const i = m[o + 8]!;
  const t = a + e + i;
  if (t > 0) {
    const s = 2 * Math.sqrt(t + 1);
    out[3] = s / 4;
    out[0] = (m[o + 7]! - m[o + 5]!) / s;
    out[1] = (m[o + 2]! - m[o + 6]!) / s;
    out[2] = (m[o + 3]! - m[o + 1]!) / s;
  } else if (a > e && a > i) {
    const s = 2 * Math.sqrt(1 + a - e - i);
    out[3] = (m[o + 7]! - m[o + 5]!) / s;
    out[0] = s / 4;
    out[1] = (m[o + 1]! + m[o + 3]!) / s;
    out[2] = (m[o + 2]! + m[o + 6]!) / s;
  } else if (e > i) {
    const s = 2 * Math.sqrt(1 + e - a - i);
    out[3] = (m[o + 2]! - m[o + 6]!) / s;
    out[0] = (m[o + 1]! + m[o + 3]!) / s;
    out[1] = s / 4;
    out[2] = (m[o + 5]! + m[o + 7]!) / s;
  } else {
    const s = 2 * Math.sqrt(1 + i - a - e);
    out[3] = (m[o + 3]! - m[o + 1]!) / s;
    out[0] = (m[o + 2]! + m[o + 6]!) / s;
    out[1] = (m[o + 5]! + m[o + 7]!) / s;
    out[2] = s / 4;
  }
  return qNormalize(out);
}

/** Quaternion to row-major 3x3 matrix, written at offset `o`. */
export function matFromQ(m: Vec, q: Vec, o = 0) {
  const x = q[0]!;
  const y = q[1]!;
  const z = q[2]!;
  const w = q[3]!;
  m[o] = 1 - 2 * (y * y + z * z);
  m[o + 1] = 2 * (x * y - z * w);
  m[o + 2] = 2 * (x * z + y * w);
  m[o + 3] = 2 * (x * y + z * w);
  m[o + 4] = 1 - 2 * (x * x + z * z);
  m[o + 5] = 2 * (y * z - x * w);
  m[o + 6] = 2 * (x * z - y * w);
  m[o + 7] = 2 * (y * z + x * w);
  m[o + 8] = 1 - 2 * (x * x + y * y);
  return m;
}

/** out = a * b for row-major 3x3 matrices at the given offsets. `out` must not overlap the inputs. */
export function matMul(out: Vec, oo: number, a: Vec, ao: number, b: Vec, bo: number) {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[oo + r * 3 + c] =
        a[ao + r * 3]! * b[bo + c]! +
        a[ao + r * 3 + 1]! * b[bo + 3 + c]! +
        a[ao + r * 3 + 2]! * b[bo + 6 + c]!;
    }
  }
}
