/** Rigid bodies on the open sea: gravity, buoyancy, drag, wind and collisions. Lengths in metres, time in seconds. */
export type Vec3 = [number, number, number];
type Wave = { size: number; power: number; data: Float32Array };

const G = 9.81;
const WATER = 1000;
const BALLAST = [0, -0.12, 0] as const; // Weight sits low, which is what turns a duck upright again
const TURN = [0.825, 0.565]; // How the second tile of waves lies, as in the shader
export const FLEET = 44;
export const MIRRORED = 12; // So many ducks show up in the water, the nearest ones

/** What swims. Gold is fast, steel takes several darts, the white one must not be hit, the crate holds ammunition. */
export type Kind = "plain" | "gold" | "steel" | "white" | "crate";
export type Duck = {
  kind: Kind;
  /** Darts it still takes */
  lives: number;
  /** Centre of mass, speed, orientation, spin */
  p: Vec3;
  v: Vec3;
  q: [number, number, number, number];
  w: Vec3;
  /** Columns of the rotation matrix */
  m: Float32Array;
  /** The water around it: height, slope across and along, and how it moves */
  water: { h: number; sx: number; sz: number; u: Vec3 };
  /** Ripples at this spot, read back from the wake: height, slopes */
  ripple: Vec3;
  /** Share of its volume under water */
  wet: number;
  /** Vertical speed against the water */
  fall: number;
  landed: boolean;
  /** Where it paddles to, in metres per second */
  course: readonly [number, number];
  /** Where it was hit, seen from the middle of the body */
  hole: Vec3 | null;
  /** Share of the inside that has filled with water */
  leak: number;
};
export type Splash = { x: number; y: number; z: number; speed: number };
export const NEAR = 9.5;
export const FAR = 32;
export type Conditions = {
  time: number;
  wind: readonly [number, number];
  /** Pushes the water: where, how fast */
  hand: { x: number; z: number; vx: number; vz: number } | null;
  /** Half the width of the view, per metre of distance */
  slope: number;
};

/** Where the surface is at a point, and how it moves. The same waves as WAVES_FRAG. */
export function seaAt(x: number, z: number, time: number, waves: Wave[]) {
  const o = [0, 0, 0];
  const u: Vec3 = [0, 0, 0];
  // Waves also carry water sideways, so first find the piece of water that ended up here.
  for (let pass = 0; pass < 3; pass++) {
    const [rx, rz] = [x - o[0], z - o[2]];
    o.fill(0);
    u.fill(0);
    waves.forEach(({ size, power, data }, tile) => {
      const [c, s] = tile ? TURN : [1, 0];
      const [tx, tz] = [(c * rx - s * rz) / size, (s * rx + c * rz) / size];
      for (let i = 0; i < data.length; i += 4) {
        const [kx, kz] = [data[i], data[i + 1]];
        const n = Math.hypot(kx, kz);
        const speed = Math.sqrt((G * 2 * Math.PI * n) / size);
        const a = 2 * Math.PI * (kx * tx + kz * tz) - speed * time + data[i + 3];
        const co = Math.cos(a) * data[i + 2] * power;
        const si = Math.sin(a) * data[i + 2] * power;
        const dx = (c * kx + s * kz) / n;
        const dz = (-s * kx + c * kz) / n;
        o[0] -= dx * si;
        o[1] += co;
        o[2] -= dz * si;
        u[0] += dx * speed * co;
        u[1] += speed * si;
        u[2] += dz * speed * co;
      }
    });
  }
  return { h: o[1], u };
}

const cross = (a: ArrayLike<number>, b: ArrayLike<number>): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const turn = (m: Float32Array, x: number, y: number, z: number): Vec3 => [m[0] * x + m[3] * y + m[6] * z, m[1] * x + m[4] * y + m[7] * z, m[2] * x + m[5] * y + m[8] * z];
function orient(d: Duck) {
  const l = Math.hypot(...d.q);
  const [x, y, z, w] = d.q.map((v) => v / l) as Duck["q"];
  d.q = [x, y, z, w];
  d.m.set([1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)]);
}

// Rough outline for bumping into each other: breast, tail, head
const BUMPERS = [[0.17, 0.02, 0, 0.32], [-0.2, 0.02, 0, 0.29], [0.24, 0.49, 0, 0.23]] as const;
const BOX = [[0.14, 0.12, 0, 0.36], [-0.14, 0.12, 0, 0.36]] as const;
export const ARMOUR = 3; // Darts that steel takes

export function createFleet(cells: readonly (readonly [number, number, number])[], cell: number) {
  const ducks: Duck[] = [];
  const parts = cells.map((c) => c.map((v, i) => v - BALLAST[i]));
  const volume = cell ** 3;
  const share = 1 / parts.length;
  const mass = parts.length * volume * WATER * 0.24; // Hollow
  const inertia = [0.075, 0.1, 0.1].map((k) => k * mass);

  /** A push at an offset from the centre of mass */
  const knock = (d: Duck, r: Vec3, j: Vec3) => {
    d.v = d.v.map((v, i) => v + j[i] / mass) as Vec3;
    const t = cross(r, j);
    const local = [0, 1, 2].map((i) => (d.m[i * 3] * t[0] + d.m[i * 3 + 1] * t[1] + d.m[i * 3 + 2] * t[2]) / inertia[i]);
    const w = turn(d.m, local[0], local[1], local[2]);
    d.w = d.w.map((v, i) => v + w[i]) as Vec3;
  };

  const feel = (d: Duck, waves: Wave[], { time, hand }: Conditions) => {
    const e = 0.32;
    const [x, , z] = d.p;
    const [l, r, b, f, c] = [[x - e, z], [x + e, z], [x, z - e], [x, z + e], [x, z]].map(([px, pz]) => seaAt(px, pz, time, waves));
    const u = c.u;
    if (hand) {
      const near = 0.5 * Math.exp(-((x - hand.x) ** 2 + (z - hand.z) ** 2) / 1.6);
      u[0] += hand.vx * near;
      u[2] += hand.vz * near;
    }
    if (!d.hole) {
      const lead = (over: number) => Math.min(Math.max(over, 0) * 0.4, 1);
      u[0] += d.course[0];
      u[2] += d.course[1] + lead(-FAR - z) - lead(z + NEAR); // Wind and waves must not carry it out of reach
    }
    d.water = { h: (l.h + r.h + b.h + f.h + 2 * c.h) / 6 + d.ripple[0], sx: (r.h - l.h) / (2 * e) + d.ripple[1], sz: (f.h - b.h) / (2 * e) + d.ripple[2], u };
  };

  const move = (d: Duck, dt: number, ahead: number, wind: Conditions["wind"]) => {
    const { h, sx, sz, u } = d.water;
    const force: Vec3 = [0, -mass * G, 0];
    const torque: Vec3 = [0, 0, 0];
    const push = (r: Vec3, f: Vec3) => {
      const t = cross(r, f);
      for (let i = 0; i < 3; i++) {
        force[i] += f[i];
        torque[i] += t[i];
      }
    };
    let wet = 0;
    const [drag, slow] = [WATER * share, 250 * share];
    for (const c of parts) {
      const r = turn(d.m, c[0], c[1], c[2]);
      const under = Math.min((h + u[1] * ahead + sx * r[0] + sz * r[2] - d.p[1] - r[1]) / cell + 0.5, 1);
      if (under <= 0) continue;
      wet += under;
      // Water collects around the hole first, so that side goes down first.
      const heel = d.hole ? 1 + 1.6 * (c[0] * d.hole[0] + c[1] * d.hole[1] + c[2] * d.hole[2]) : 1;
      const lift = WATER * volume * G * under * Math.max(1 - d.leak * heel, 0);
      const s = cross(d.w, r);
      const rel = [d.v[0] + s[0] - u[0], d.v[1] + s[1] - u[1], d.v[2] + s[2] - u[2]];
      const q = drag * Math.hypot(...rel);
      push(r, [
        -sx * lift - under * (slow + q) * rel[0], // Pressure acts at right angles to the surface, so ducks slide down waves
        lift - under * (7 * slow + q) * rel[1],
        -sz * lift - under * (slow + q) * rel[2],
      ]);
    }
    d.wet = wet * share;
    d.fall = d.v[1] - u[1];
    const blow = [wind[0] - d.v[0], wind[1] - d.v[2]];
    const gale = 0.27 * Math.hypot(...blow) * (1 - d.wet) * (d.landed ? 1 : 0);
    push(turn(d.m, -0.06, 0.3, 0), [blow[0] * gale, 0, blow[1] * gale]);

    // It turns its beak to where it is going.
    if (d.landed && !d.hole) torque[1] += mass * 0.9 * (d.m[2] * d.course[0] - d.m[0] * d.course[1]);

    // A body in water has to move some of the water along with it.
    const heavy = 1 + Math.min(d.wet * 4, 1);
    for (let i = 0; i < 3; i++) d.v[i] += (force[i] / (mass * heavy)) * dt;
    const local = [0, 1, 2].map((i) => (d.m[i * 3] * torque[0] + d.m[i * 3 + 1] * torque[1] + d.m[i * 3 + 2] * torque[2]) / (inertia[i] * heavy));
    const spin = turn(d.m, local[0], local[1], local[2]);
    for (let i = 0; i < 3; i++) {
      d.w[i] += spin[i] * dt;
      d.p[i] += d.v[i] * dt;
    }
    const [x, y, z, w] = d.q;
    const [a, b, c] = d.w.map((v) => v * dt * 0.5);
    d.q = [x + a * w + b * z - c * y, y + b * w + c * x - a * z, z + c * w + a * y - b * x, w - a * x - b * y - c * z];
    orient(d);
  };

  const bump = (a: Duck, b: Duck) => {
    if (Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]) > 1.7) return;
    for (const s of BUMPERS)
      for (const t of BUMPERS) {
        const ra = turn(a.m, s[0] - BALLAST[0], s[1] - BALLAST[1], s[2]);
        const rb = turn(b.m, t[0] - BALLAST[0], t[1] - BALLAST[1], t[2]);
        const n = [0, 1, 2].map((i) => b.p[i] + rb[i] - a.p[i] - ra[i]) as Vec3;
        const gap = Math.hypot(...n) || 1e-4;
        const deep = s[3] + t[3] - gap;
        if (deep <= 0) continue;
        for (let i = 0; i < 3; i++) {
          n[i] /= gap;
          ra[i] += n[i] * s[3];
          rb[i] -= n[i] * t[3];
          a.p[i] -= n[i] * deep * 0.3;
          b.p[i] += n[i] * deep * 0.3;
        }
        const [wa, wb] = [cross(a.w, ra), cross(b.w, rb)];
        const closing = n.reduce((sum, v, i) => sum + v * (b.v[i] + wb[i] - a.v[i] - wa[i]), 0);
        if (closing >= 0) continue;
        const j = (-1.45 * closing * mass) / 3.2; // Rubber gives some of it back
        knock(a, ra, n.map((v) => -v * j) as Vec3);
        knock(b, rb, n.map((v) => v * j) as Vec3);
      }
  };

  const add = (p: Vec3, v: Vec3, w: Vec3, course: Duck["course"], landed: boolean, kind: Kind) => {
    const yaw = Math.atan2(-course[1], course[0]);
    const duck: Duck = { kind, lives: kind === "steel" ? ARMOUR : 1, p, v, w, q: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], m: new Float32Array(9), water: { h: 0, sx: 0, sz: 0, u: [0, 0, 0] }, ripple: [0, 0, 0], wet: 0, fall: 0, landed, course, hole: null, leak: 0 };
    orient(duck);
    ducks.push(duck);
  };

  return {
    ducks,
    /** Sets a duck afloat. */
    swim(x: number, z: number, course: Duck["course"], waves: Wave[], time: number, kind: Kind = "plain") {
      add([x, seaAt(x, z, time, waves).h - 0.05, z], [course[0], 0, course[1]], [0, 0, 0], course, true, kind);
    },
    /** Throws a duck so that it comes down at x, z after some seconds. */
    leap(from: Vec3, x: number, z: number, seconds: number, course: Duck["course"], kind: Kind = "plain") {
      const roll = () => (Math.random() - 0.5) * 2;
      add(from, [(x - from[0]) / seconds, (0.1 - from[1]) / seconds + (G * seconds) / 2, (z - from[2]) / seconds], [roll() * 1.5, roll() * 1.5, roll() * 3], course, false, kind);
    },
    /** Every duck on a line, and where it is met. `slack` widens the aim, in metres per metre of distance. */
    aim(from: Vec3, along: Vec3, slack: number) {
      const size = Math.hypot(...along);
      const dir = along.map((v) => v / size) as Vec3;
      return ducks.flatMap((duck) => {
        const met: { duck: Duck; reach: number; at: Vec3 }[] = [];
        const middle = turn(duck.m, -BALLAST[0], -BALLAST[1], -BALLAST[2]);
        for (const s of duck.kind === "crate" ? BOX : BUMPERS) {
          const r = turn(duck.m, s[0] - BALLAST[0], s[1] - BALLAST[1], s[2]);
          const to = r.map((v, i) => v + duck.p[i] - from[i]) as Vec3;
          const mid = to.reduce((sum, v, i) => sum + v * dir[i], 0);
          const miss = Math.sqrt(Math.max(to.reduce((sum, v) => sum + v * v, 0) - mid * mid, 0));
          if (mid < 0 || miss > s[3] + (duck.kind === "white" ? -0.03 : slack * mid)) continue; // Nobody hits a white one by a hair's breadth.
          const reach = mid - Math.sqrt(Math.max(s[3] ** 2 - miss ** 2, 0));
          // A narrow miss still counts, so pull the point onto the duck.
          const pull = miss > s[3] ? 1 - s[3] / miss : 0;
          const at = dir.map((v, i) => from[i] + v * reach - duck.p[i] - middle[i] + (to[i] - v * mid) * pull) as Vec3;
          met.push({ duck, reach, at });
        }
        return met.sort((a, b) => a.reach - b.reach).slice(0, 1);
      });
    },
    /** A hit at a spot of the body: it jolts the duck, and the last one it can take makes it leak. */
    pierce(d: Duck, spot: Vec3, along: Vec3) {
      const size = Math.hypot(...along);
      if (--d.lives < 1) d.hole = spot;
      knock(d, turn(d.m, spot[0] - BALLAST[0], spot[1] - BALLAST[1], spot[2] - BALLAST[2]), along.map((v, i) => mass * ((v / size) * 2.6 + (i === 1 ? 1.1 : 0))) as Vec3);
    },
    step(dt: number, waves: Wave[], now: Conditions) {
      const splashes: Splash[] = [];
      if (!dt) return splashes;
      for (const d of ducks) feel(d, waves, now);
      const steps = Math.ceil(dt * 240 - 1e-6);
      for (let i = 0; i < steps; i++) {
        for (const d of ducks) {
          const dry = d.wet < 0.03;
          move(d, dt / steps, (dt * i) / steps, now.wind);
          if (dry && d.wet >= 0.03 && d.fall < -1.6) splashes.push({ x: d.p[0], y: d.water.h, z: d.p[2], speed: -d.fall });
          if (d.wet >= 0.03) d.landed = true;
        }
        for (let a = 0; a < ducks.length; a++) for (let b = a + 1; b < ducks.length; b++) bump(ducks[a], ducks[b]);
      }
      for (let i = ducks.length - 1; i >= 0; i--) {
        const d = ducks[i];
        if (d.hole && d.wet) d.leak = Math.min(d.leak + dt * 0.55, 1);
        const gone = d.p[0] * Math.sign(d.course[0]) > -d.p[2] * now.slope + 1.6;
        if (gone || d.p[1] < d.water.h - 1.7) ducks.splice(i, 1);
      }
      return splashes;
    },
    /** Where the middle of the body is, for drawing */
    origin: (d: Duck): Vec3 => turn(d.m, -BALLAST[0], -BALLAST[1], -BALLAST[2]).map((v, i) => v + d.p[i]) as Vec3,
  };
}
export type Fleet = ReturnType<typeof createFleet>;
