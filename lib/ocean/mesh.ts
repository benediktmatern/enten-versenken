/** Solid shapes described by their distance to the surface, and the triangles to draw them. */
export type Vec3 = readonly [number, number, number];

export const ball = (x: number, y: number, z: number, c: Vec3, r: Vec3) => {
  const [a, b, d] = [(x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]];
  const k = Math.hypot(a, b, d);
  return (k * (k - 1)) / Math.max(Math.hypot(a / r[0], b / r[1], d / r[2]), 1e-6);
};
export const blend = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
};

/** A block with rounded edges: centre, half its size, radius */
export const block = (x: number, y: number, z: number, c: Vec3, h: Vec3, r: number) => {
  const [a, b, d] = [Math.abs(x - c[0]) - h[0] + r, Math.abs(y - c[1]) - h[1] + r, Math.abs(z - c[2]) - h[2] + r];
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(d, 0)) + Math.min(Math.max(a, b, d), 0) - r;
};
/** A rod along x: centre, radius, half its length, rounding */
export const rod = (x: number, y: number, z: number, c: Vec3, radius: number, half: number, r: number) => {
  const [a, b] = [Math.hypot(y - c[1], z - c[2]) - radius + r, Math.abs(x - c[0]) - half + r];
  return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - r;
};

export type Solid = { shape: (x: number, y: number, z: number) => number; tone?: (x: number, y: number, z: number) => Vec3; low: Vec3; high: Vec3; cell: number };
export type Mesh = { points: Float32Array; index: Uint16Array };

/** Triangles with position, normal, how open each point is to the sky, and colour (10 numbers per corner). Built in small bites, so nothing stutters. */
export async function solidMesh({ shape, tone, low, high, cell }: Solid): Promise<Mesh> {
  let since = performance.now();
  const breathe = async () => {
    if (performance.now() - since < 5) return;
    await new Promise((go) => setTimeout(go, 8));
    since = performance.now();
  };
  const n = high.map((v, i) => Math.ceil((v - low[i]) / cell) + 1);
  const id = (i: number, j: number, k: number) => i + n[0] * (j + n[1] * k);
  const field = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++)
    for (let j = 0; j < n[1]; j++) {
      for (let i = 0; i < n[0]; i++) field[id(i, j, k)] = shape(low[0] + i * cell, low[1] + j * cell, low[2] + k * cell);
      await breathe();
    }

  /** Distance to the surface, read from the finished grid. Outside of it there is nothing but room. */
  const room = (x: number, y: number, z: number) => {
    const [a, b, c] = [(x - low[0]) / cell, (y - low[1]) / cell, (z - low[2]) / cell];
    const [i, j, k] = [Math.floor(a), Math.floor(b), Math.floor(c)];
    if (i < 0 || j < 0 || k < 0 || i > n[0] - 2 || j > n[1] - 2 || k > n[2] - 2) return Infinity;
    const [f, g, h] = [a - i, b - j, c - k];
    const o = id(i, j, k);
    const [v, w] = [n[0], n[0] * n[1]];
    const row = (at: number) => field[at] * (1 - f) + field[at + 1] * f;
    return (row(o) * (1 - g) + row(o + v) * g) * (1 - h) + (row(o + w) * (1 - g) + row(o + v + w) * g) * h;
  };

  // One corner for every cell the surface runs through, at the average of its crossings
  const corner = new Int32Array(field.length).fill(-1);
  const points: number[] = [];
  const index: number[] = [];
  for (let k = 0; k < n[2] - 1; k++)
    for (let j = 0; j < n[1] - 1; j++) {
      await breathe();
      for (let i = 0; i < n[0] - 1; i++) {
        const sum = [0, 0, 0];
        let hits = 0;
        for (let a = 0; a < 8; a++)
          for (const bit of [1, 2, 4]) {
            if (a & bit) continue;
            const at = (c: number) => field[id(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))];
            const [p, q] = [at(a), at(a | bit)];
            if (p < 0 === q < 0) continue;
            const t = p / (p - q);
            sum[0] += (a & 1) + (bit === 1 ? t : 0);
            sum[1] += ((a >> 1) & 1) + (bit === 2 ? t : 0);
            sum[2] += (a >> 2) + (bit === 4 ? t : 0);
            hits++;
          }
        if (!hits) continue;
        const [x, y, z] = [i, j, k].map((v, axis) => low[axis] + (v + sum[axis] / hits) * cell);
        const e = cell * 0.2;
        const g = [shape(x + e, y, z) - shape(x - e, y, z), shape(x, y + e, z) - shape(x, y - e, z), shape(x, y, z + e) - shape(x, y, z - e)];
        const l = Math.hypot(...g) || 1;
        const [nx, ny, nz] = g.map((v) => v / l);
        // Ambient occlusion: how much of the sky seven cones around the normal still reach, near and far
        const [ux, uy, uz] = Math.abs(ny) < 0.9 ? [nz, 0, -nx] : [0, -nz, ny];
        const ul = Math.hypot(ux, uy, uz) || 1;
        const [sx, sy, sz] = [ux / ul, uy / ul, uz / ul];
        const [tx, ty, tz] = [ny * sz - nz * sy, nz * sx - nx * sz, nx * sy - ny * sx];
        let open = 0;
        for (let c = 0; c < 7; c++) {
          const [up, out] = c ? [0.5, 0.866] : [1, 0];
          const [ca, sa] = [Math.cos(c * 1.0472) * out, Math.sin(c * 1.0472) * out];
          const [dx, dy, dz] = [nx * up + sx * ca + tx * sa, ny * up + sy * ca + ty * sa, nz * up + sz * ca + tz * sa];
          let free = 1;
          for (const r of [cell * 2.5, cell * 5, cell * 10, cell * 18]) free = Math.min(free, room(x + dx * r, y + dy * r, z + dz * r) / (r * up * 0.9));
          open += Math.max(free, 0) * (c ? 0.115 : 0.31);
        }
        corner[id(i, j, k)] = points.length / 10;
        points.push(x, y, z, nx, ny, nz, open, ...(tone?.(x - nx * e, y - ny * e, z - nz * e) ?? [1, 1, 1]));
      }
    }
  // A square across every edge that crosses the surface
  const step = [1, n[0], n[0] * n[1]];
  for (let k = 1; k < n[2] - 1; k++)
    for (let j = 1; j < n[1] - 1; j++)
      for (let i = 1; i < n[0] - 1; i++) {
        const here = id(i, j, k);
        for (let axis = 0; axis < 3; axis++) {
          const inside = field[here] < 0;
          if (inside === field[here + step[axis]] < 0) continue;
          const [u, v] = [step[(axis + 1) % 3], step[(axis + 2) % 3]];
          const [a, b, c, d] = [corner[here - u - v], corner[here - v], corner[here], corner[here - u]];
          index.push(...(inside ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
        }
      }
  return { points: new Float32Array(points), index: new Uint16Array(index) };
}

