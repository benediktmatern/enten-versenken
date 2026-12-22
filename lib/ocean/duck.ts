/**
 * A bath duck, about a metre long so it holds its own on the open sea. Faces +x, y is up.
 * Its shape is a blend of rounded solids. From that come the mesh to draw and the small cells that carry its buoyancy.
 */
import { ball, blend, solidMesh, type Vec3 } from "./mesh";

/** Distance to the surface, negative inside */
export function duckShape(x: number, y: number, side: number) {
  const z = Math.sqrt(side * side + 0.0009) - 0.012; // Both halves alike, without a crease in the middle
  let d = ball(x, y, z, [-0.03, 0, 0], [0.47, 0.29, 0.35]);
  d = blend(d, ball(x, y, z, [0.17, 0.03, 0], [0.31, 0.3, 0.31]), 0.12); // Breast
  // Tail, bent upwards
  const [tx, ty] = [x + 0.42, y - 0.17];
  d = blend(d, ball(tx * 0.8 - ty * 0.6, tx * 0.6 + ty * 0.8, z, [0, 0, 0], [0.19, 0.075, 0.14]), 0.17);
  // Wings, with lifted tips
  const lift = y - 0.05 - Math.max(-x - 0.05, 0) ** 2 * 1.3;
  d = blend(d, ball(x, lift, z, [-0.07, 0, 0.325], [0.25, 0.125, 0.06]), 0.035);
  d = -blend(-d, y + 0.25, 0.08); // Flat underneath
  d = blend(d, ball(x, y, z, [0.23, 0.49, 0], [0.235, 0.232, 0.225]), 0.09); // Head
  d = blend(d, ball(x, y, z, [0.3, 0.42, 0.1], [0.13, 0.11, 0.1]), 0.06); // Cheeks
  // Beak: a wide upper half that curls up, and a smaller one below
  const curl = y - Math.max(x - 0.46, 0) ** 2 * 1.6;
  const beak = Math.min(ball(x, curl, z, [0.47, 0.455, 0], [0.17, 0.036, 0.125]), ball(x, curl, z, [0.45, 0.405, 0], [0.13, 0.026, 0.095]));
  d = blend(d, beak, 0.022);
  return blend(d, ball(x, y, z, [0.392, 0.545, 0.142], [0.034, 0.045, 0.034]), 0.008); // Eyes
}

export const duckMesh = () => solidMesh({ shape: duckShape, low: [-0.74, -0.34, -0.48], high: [0.7, 0.82, 0.48], cell: 0.02 });

/** The inside, as a list of cell centres */
export function duckCells(size: number) {
  const cells: Vec3[] = [];
  for (let x = -0.7; x < 0.7; x += size) for (let y = -0.32; y < 0.8; y += size) for (let z = size / 2 - Math.ceil(0.5 / size) * size; z < 0.5; z += size) if (duckShape(x, y, z) < 0) cells.push([x, y, z]);
  return cells;
}
