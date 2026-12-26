// The shape of the visor: flat drawings are laid onto curved glass. The shaders in pen.ts do the same.

/** How far the top and bottom come in at the sides, how far the sides come in at the corners, and how much
 *  things narrow towards the sides. */
export const BEND = [0.125, 0.034, 0.05] as const;

/** Where a point of the flat drawing appears in the window. */
export function bend(x: number, y: number, width: number, height: number, out: { x: number; y: number }) {
  const u = (x / width) * 2 - 1;
  const v = (y / height) * 2 - 1;
  const [k, side, narrow] = BEND;
  out.x = (u * (1 + narrow * (1 - u * u)) * (1 - side * v * v) * 0.5 + 0.5) * width;
  out.y = (v * (1 - k * u * u) * 0.5 + 0.5) * height;
  return out;
}
