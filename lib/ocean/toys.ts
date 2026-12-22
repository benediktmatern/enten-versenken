import { ball, blend, block, rod, type Solid, type Vec3 } from "./mesh";

/** Everything else that is solid. All of it faces +x, y is up. Lengths in metres. */
const WHITE: Vec3 = [0.78, 0.77, 0.74];
const DARK: Vec3 = [0.04, 0.042, 0.048];
const ORANGE: Vec3 = [0.93, 0.24, 0.016];
const GREY: Vec3 = [0.4, 0.43, 0.46];

type Part = readonly [distance: number, tone: Vec3];
const solid = (parts: (x: number, y: number, z: number) => Part[], low: Vec3, high: Vec3, cell: number): Solid => ({
  shape: (x, y, z) => parts(x, y, z).reduce((d, [v]) => Math.min(d, v), Infinity),
  tone: (x, y, z) => parts(x, y, z).reduce((a, b) => (b[0] < a[0] ? b : a))[1],
  low,
  high,
  cell,
});

/** The blaster, without drum and pump */
export const BLASTER = solid(
  (x, y, side) => {
    const z = Math.abs(side);
    const notch = Math.max(Math.abs(((((x + 1) % 0.032) + 0.032) % 0.032) - 0.016) - 0.007, 0.101 - y);
    const lean = x + (y + 0.05) * 0.32;
    return [
      [block(x, y, z, [0.015, 0.082, 0], [0.165, 0.017, 0.021], 0.008), WHITE],
      [Math.max(block(x, y, z, [-0.02, 0.101, 0], [0.125, 0.009, 0.012], 0.003), -notch), DARK],
      [blend(block(x, y, z, [-0.098, 0.005, 0], [0.024, 0.088, 0.025], 0.01), block(x, y, z, [-0.135, 0.045, 0], [0.036, 0.04, 0.023], 0.018), 0.02), WHITE],
      [block(lean, y, z, [-0.125, -0.13, 0], [0.031, 0.085, 0.019], 0.014), DARK],
      [block(x, y, z, [0.1, 0.012, 0], [0.027, 0.08, 0.031], 0.01), WHITE],
      [block(x, y, z, [0.1, 0.012, 0.031], [0.013, 0.05, 0.004], 0.002), ORANGE],
      [rod(x, y, z, [0.21, 0.045, 0], 0.03, 0.09, 0.006), WHITE],
      [Math.max(rod(x, y, z, [0.322, 0.045, 0], 0.027, 0.028, 0.006), 0.0155 - Math.hypot(y - 0.045, z)), ORANGE],
      [rod(x, y, z, [0.21, -0.022, 0], 0.013, 0.11, 0.004), DARK],
      [block(x, y, z, [0.285, 0.084, 0], [0.009, 0.013, 0.005], 0.003), ORANGE],
      [block(x, y, z, [0, -0.08, 0], [0.1, 0.011, 0.017], 0.006), WHITE],
      [block(x, y, z, [-0.05, -0.108, 0], [0.007, 0.02, 0.006], 0.004), ORANGE],
    ];
  },
  [-0.21, -0.24, -0.05],
  [0.37, 0.125, 0.05],
  0.0045,
);
export const CHAMBERS = 0.042; // How far the darts sit from the axis of the drum
export const DRUM = solid(
  (x, y, z) => {
    const around = Math.atan2(z, y);
    const step = Math.PI / 4;
    const a = around - Math.round(around / step) * step;
    const r = Math.hypot(y, z);
    const hole = Math.hypot(r * Math.cos(a) - CHAMBERS, r * Math.sin(a)) - 0.0118;
    const flute = Math.hypot(r * Math.cos(Math.abs(a) - step / 2) - 0.068, r * Math.sin(Math.abs(a) - step / 2)) - 0.01;
    return [[Math.max(rod(x, y, z, [0, 0, 0], 0.064, 0.06, 0.006), -hole, -flute), GREY]];
  },
  [-0.07, -0.074, -0.074],
  [0.07, 0.074, 0.074],
  0.004,
);
export const PUMP = solid(
  (x, y, z) => [[block(x, y, z, [0, 0, 0], [0.056, 0.027 + 0.003 * Math.sign(Math.sin(x * 330)), 0.03], 0.012), ORANGE]],
  [-0.07, -0.04, -0.04],
  [0.07, 0.04, 0.04],
  0.0045,
);

/** A foam dart. The rim of its suction cup is at x = 0. As big as fits a duck this size. */
export const DART_LENGTH = 0.44;
export const DART = solid(
  (x, y, z) => {
    const r = Math.hypot(y, z);
    const t = Math.min(Math.max((x + 0.085) / 0.085, 0), 1);
    const cup = Math.max((r - 0.02 - 0.05 * t ** 2.2) * 0.75, x, -0.12 - x, -(Math.hypot(x - 0.05, r) - 0.066));
    return [
      [rod(x, y, z, [-0.265, 0, 0], 0.036, 0.175, 0.008), WHITE],
      [cup, ORANGE],
    ];
  },
  [-0.46, -0.085, -0.085],
  [0.02, 0.085, 0.085],
  0.0085,
);

/** A crate of ammunition: planks in a frame, with a luminous band around it */
const LIME: Vec3 = [0.6, 1, 0.0];
const OLIVE: Vec3 = [0.2, 0.23, 0.12];
export const crateShape = (x: number, y: number, z: number) => Math.min(block(x, y - 0.12, z, [0, 0, 0], [0.4, 0.27, 0.31], 0.02), block(x, y - 0.12, z, [0, 0, 0], [0.43, 0.075, 0.34], 0.012));
export const CRATE = solid(
  (x, y, z) => {
    const h = y - 0.12;
    const gap = Math.max(0.006 - Math.abs(Math.abs(h) - 0.17), 0);
    // Only the edges of the box: a tunnel runs through each pair of sides.
    const [a, b, c] = [Math.abs(x) - 0.33, Math.abs(h) - 0.2, Math.abs(z) - 0.24];
    const frame = Math.max(block(x, h, z, [0, 0, 0], [0.425, 0.295, 0.335], 0.012), -Math.max(a, b), -Math.max(b, c), -Math.max(a, c));
    return [
      [block(x, h, z, [0, 0, 0], [0.4, 0.27, 0.31], 0.02) + gap, OLIVE],
      [frame, DARK],
      [block(x, h, z, [0, 0, 0], [0.43, 0.075, 0.34], 0.012), Math.abs((((x + z + h * 0.8 + 4) % 0.16) + 0.16) % 0.16 - 0.08) < 0.045 ? LIME : DARK],
    ];
  },
  [-0.47, -0.22, -0.38],
  [0.47, 0.45, 0.38],
  0.016,
);

/** A gull with its wings spread. They bend in the shader. */
export const GULL = solid(
  (x, y, side) => {
    const z = Math.sqrt(side * side + 0.0004) - 0.008;
    const sweep = x - 0.05 + 0.5 * Math.max(z - 0.36, 0) - 0.16 * Math.min(z, 0.36);
    const wing = ball(sweep, y - 0.03, z, [0, 0, 0.42], [0.125, 0.021, 0.44]);
    const body = blend(blend(ball(x, y, z, [0, 0, 0], [0.3, 0.095, 0.088]), ball(x, y, z, [0.27, 0.055, 0], [0.085, 0.068, 0.062]), 0.09), ball(x, y, z, [-0.34, 0.015, 0], [0.15, 0.018, 0.09]), 0.08);
    return [
      [body, WHITE],
      [wing, z > 0.64 ? DARK : z > 0.07 ? GREY : WHITE],
      [ball(x, y + Math.max(x - 0.4, 0) ** 2 * 3, z, [0.38, 0.045, 0], [0.09, 0.02, 0.017]), ORANGE],
      [ball(x, y, z, [0.315, 0.078, 0.043], [0.013, 0.013, 0.013]), DARK],
    ];
  },
  [-0.54, -0.13, -0.9],
  [0.52, 0.17, 0.9],
  0.0165,
);
