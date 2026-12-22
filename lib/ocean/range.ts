import type { Vec3 as Point } from "./mesh";
import { duckShape } from "./duck";
import { crateShape } from "./toys";
import { FAR, type Duck, type Fleet, type Vec3 } from "./float";

/** What flies: gulls, and the foam darts on their way to a target, stuck to it, or adrift on the sea. */
export type Gull = {
  p: Vec3;
  v: Vec3;
  /** Columns of the rotation matrix */
  m: Float32Array;
  heading: number;
  height: number;
  seed: number;
  /** Angle of the inner and outer half of the wing */
  wings: [number, number];
  hit: boolean;
  wet: boolean;
  spin: number;
};
/** The boss: the same duck, as tall as a house */
export type Giant = { p: Vec3; m: Float32Array; size: number; gone: boolean; /** Out of reach under water */ deep: boolean };
/** A duck the boss has hurled at the player */
export type Bomb = { p: Vec3; m: Float32Array; from: Vec3; goal: Vec3; v: Vec3; age: number; seconds: number; hit: boolean; spin: number };
export type Target = { kind: "bomb"; it: Bomb } | { kind: "duck"; it: Duck } | { kind: "gull"; it: Gull } | { kind: "boss"; it: Giant };
export type Dart = {
  p: Vec3;
  v: Vec3;
  m: Float32Array;
  size: number;
  state: "flying" | "stuck" | "adrift";
  age: number;
  from: Vec3;
  seconds: number;
  target: Target | null;
  /** Where it sits on the target, and which way it points, as the target sees it */
  spot: Vec3;
  way: Vec3;
  /** What it multiplies the points by */
  worth: number;
};
const DARTS = 70;

/** A rotation that faces along `d`, rolled by `roll` */
export function facing(d: Point, roll = 0): Float32Array {
  const l = Math.hypot(...d) || 1;
  const [x, y, z] = d.map((v) => v / l);
  const flat = Math.hypot(x, z) || 1e-6;
  const right = [-z / flat, 0, x / flat];
  const up = [right[1] * z - right[2] * y, right[2] * x - right[0] * z, right[0] * y - right[1] * x];
  const [c, s] = [Math.cos(roll), Math.sin(roll)];
  return new Float32Array([x, y, z, ...up.map((v, i) => v * c + right[i] * s), ...right.map((v, i) => v * c - up[i] * s)]);
}
export const turned = (m: Float32Array, [x, y, z]: Point): Vec3 => [m[0] * x + m[3] * y + m[6] * z, m[1] * x + m[4] * y + m[7] * z, m[2] * x + m[5] * y + m[8] * z];
const back = (m: Float32Array, [x, y, z]: Point): Vec3 => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];

type World = {
  dt: number;
  /** Half the width of the view, per metre of distance */
  slope: number;
  sea: (x: number, z: number) => { h: number; u: Vec3 };
  strike: (dart: Dart) => void;
  splash: (p: Vec3, power: number) => void;
  /** One of the bombs has got through. */
  struck: () => void;
};

export function createRange(fleet: Fleet) {
  const gulls: Gull[] = [];
  const bombs: Bomb[] = [];
  let darts: Dart[] = [];
  const middle = (t: Target) => (t.kind === "duck" ? fleet.origin(t.it) : t.it.p);
  const spent = (t: Target) => (t.kind === "duck" ? Boolean(t.it.hole) : t.kind !== "boss" && t.it.hit);
  const coming = (t: Target) => darts.filter((d) => d.state === "flying" && d.target?.it === t.it).length;
  /** Enough darts are on their way already. */
  const targeted = (t: Target) => coming(t) >= (t.kind === "duck" ? t.it.lives : 1);

  const plunge = (b: Bomb, { dt, sea, splash, struck }: World) => {
    b.age += dt;
    b.spin += dt * (b.hit ? 9 : 1.6);
    if (b.hit) {
      b.v[1] -= 9.81 * dt;
      b.p = b.p.map((v, i) => v + b.v[i] * dt) as Vec3;
      b.m = facing([b.m[0], b.m[1], b.m[2]], b.spin);
      const { h } = sea(b.p[0], b.p[2]);
      if (b.p[1] > h) return true;
      if (b.p[2] < -4) splash([b.p[0], h, b.p[2]], 1);
      return false;
    }
    // Quick at first, then it seems to hang in the air in front of the player.
    const t = Math.min(b.age / b.seconds, 1);
    const near = 1 - (1 - t) ** 1.9;
    const before = b.p;
    b.p = b.from.map((v, i) => v + (b.goal[i] - v) * near + (i === 1 ? Math.sin(near * Math.PI) * 2 : 0)) as Vec3;
    if (dt) b.v = b.p.map((v, i) => (v - before[i]) / dt) as Vec3;
    b.m = facing(b.goal.map((v, i) => v - b.from[i]) as Vec3, Math.sin(b.spin * 2.2) * 0.5);
    if (t < 1) return true;
    if (coming({ kind: "bomb", it: b })) return (b.hit = true); // Caught at the very last moment
    struck();
    return false;
  };

  const soar = (g: Gull, { dt, sea, splash }: World) => {
    g.seed += dt;
    if (g.hit) {
      if (!g.wet) {
        g.v[1] -= 9.81 * dt;
        for (let i = 0; i < 3; i++) g.v[i] *= 1 - 0.55 * dt;
        g.spin += dt * 7;
        g.wings = [0.9 + Math.sin(g.seed * 19) * 0.25, 0.7];
        const { h } = sea(g.p[0], g.p[2]);
        if (g.p[1] < h) {
          g.wet = true;
          splash([g.p[0], h, g.p[2]], 0.75);
          g.v = [0, -0.55, 0];
        }
      }
      g.m = facing([Math.cos(g.heading), -0.7, Math.sin(g.heading)], g.spin);
    } else {
      const veer = Math.sin(g.seed * 0.83) * 0.32 + Math.sin(g.seed * 0.37 + 2) * 0.22;
      g.heading += veer * dt;
      const pace = 6.4 + Math.sin(g.seed * 0.6) * 1.3;
      const climb = (g.height + Math.sin(g.seed * 0.9) * 0.8 - g.p[1]) * 0.8;
      g.v = [Math.cos(g.heading) * pace, climb, Math.sin(g.heading) * pace];
      // A few strokes, then it glides
      const effort = Math.min(Math.max(Math.sin(g.seed * 0.9) * 1.6 + 0.7 + climb * 0.4, 0), 1);
      const beat = g.seed * 15;
      g.wings = [0.14 + Math.sin(beat) * 0.52 * effort, -0.16 + Math.sin(beat - 1.1) * 0.55 * effort];
      g.m = facing([g.v[0], climb * 0.6, g.v[2]], veer * 1.3);
    }
    for (let i = 0; i < 3; i++) g.p[i] += g.v[i] * dt;
  };

  const fly = (d: Dart, world: World) => {
    const { dt, sea, strike, splash } = world;
    d.age += dt;
    if (d.state === "flying" && d.target) {
      const t = Math.min(d.age / d.seconds, 1);
      const goal = turned(d.target.it.m, d.spot).map((v, i) => v + middle(d.target!)[i]) as Vec3;
      const before = d.p;
      d.p = d.from.map((v, i) => v + (goal[i] - v) * t + (i === 1 ? Math.sin(t * Math.PI) * d.seconds * 0.5 : 0)) as Vec3;
      d.size = Math.min(0.24 + t * 3, 1) + (d.target.kind === "boss" ? t * 4 : 0); // On the boss they grow, or nobody would see them.
      if (t > 0) d.m = facing(d.p.map((v, i) => v - before[i]) as Vec3, d.age * 14);
      if (t < 1) return;
      d.way = back(d.target.it.m, goal.map((v, i) => v - d.from[i]) as Vec3);
      d.state = "stuck";
      d.age = 0;
      strike(d);
    }
    if (d.state === "stuck") {
      // It quivers after the impact.
      const shake = Math.exp(-d.age * 5) * 0.5;
      const way = turned(d.target!.it.m, d.way);
      const l = Math.hypot(...way);
      d.p = turned(d.target!.it.m, d.spot).map((v, i) => v + middle(d.target!)[i]) as Vec3;
      d.m = facing([way[0] / l + Math.sin(d.age * 38) * shake * 0.4, way[1] / l + Math.sin(d.age * 46) * shake, way[2] / l]);
      return;
    }
    const { h, u } = Math.abs(d.p[2]) < 60 ? sea(d.p[0], d.p[2]) : { h: 0, u: [0, 0, 0] };
    if (d.state === "flying") {
      d.size = Math.min(0.24 + d.age * 6, 1);
      d.v[1] -= 9.81 * dt;
      for (let i = 0; i < 3; i++) {
        d.v[i] *= 1 - 0.9 * dt; // Foam is light, the air soon stops it.
        d.p[i] += d.v[i] * dt;
      }
      d.m = facing(d.v, d.age * 14);
      if (d.p[1] > h) return;
      d.state = "adrift";
      d.age = 0;
      splash([d.p[0], h, d.p[2]], 0.35);
      d.way = [d.v[0], 0, d.v[2]];
    }
    // Lies on the water, and after a while soaks it up.
    const spot = 0.02 - Math.max(d.age - 9, 0) * 0.08;
    d.p = [d.p[0] + u[0] * dt, d.p[1] + (h + spot - d.p[1]) * Math.min(dt * 9, 1), d.p[2] + u[2] * dt];
    d.m = facing([d.way[0], Math.hypot(d.way[0], d.way[2]) * (Math.sin(d.age * 1.7) * 0.12 - 0.05 + Math.exp(-d.age * 3) * -0.6), d.way[2]]);
  };

  return {
    gulls,
    bombs,
    hurl(from: Vec3, goal: Vec3, seconds: number) {
      bombs.push({ p: [...from], from, goal, v: [0, 0, 0], m: facing(goal.map((v, i) => v - from[i]) as Vec3), age: 0, seconds, hit: false, spin: Math.random() * 6 });
    },
    /** How many more darts a target takes, counting those on their way */
    needs: (t: Target) => (t.kind === "duck" ? t.it.lives : 1) - coming(t),
    darts: () => darts,
    spent,
    /** Sends a gull across the picture. */
    release(slope: number) {
      const d = 15 + Math.random() * 17;
      const side = Math.random() < 0.5 ? -1 : 1;
      const heading = (side > 0 ? 0 : Math.PI) + (Math.random() - 0.5) * 0.5;
      const height = 3.6 + Math.random() * d * 0.17;
      gulls.push({ p: [-side * (d * slope + 1.5), height, -d], v: [0, 0, 0], m: facing([side, 0, 0]), heading, height, seed: Math.random() * 60, wings: [0, 0], hit: false, wet: false, spin: 0 });
    },
    /** The first target on a line. Fresh ones win over those already hit. */
    aim(from: Vec3, along: Vec3, slack: number) {
      const size = Math.hypot(...along);
      const dir = along.map((v) => v / size) as Vec3;
      const found: { target: Target; reach: number; at: Vec3 }[] = [];
      for (const { duck, reach, at } of fleet.aim(from, along, slack)) found.push({ target: { kind: "duck", it: duck }, reach, at });
      for (const it of gulls) {
        const to = it.p.map((v, i) => v - from[i]) as Vec3;
        const mid = to.reduce((sum, v, i) => sum + v * dir[i], 0);
        const miss = Math.sqrt(Math.max(to.reduce((sum, v) => sum + v * v, 0) - mid * mid, 0));
        if (mid > 0 && miss < 0.34 + slack * 1.6 * mid) found.push({ target: { kind: "gull", it }, reach: mid, at: [0, 0, 0] });
      }
      for (const it of bombs) {
        const to = it.p.map((v, i) => v - from[i]) as Vec3;
        const mid = to.reduce((sum, v, i) => sum + v * dir[i], 0);
        const miss = Math.sqrt(Math.max(to.reduce((sum, v) => sum + v * v, 0) - mid * mid, 0));
        if (mid > 0 && miss < 0.5 + slack * 1.8 * mid) found.push({ target: { kind: "bomb", it }, reach: mid, at: [0, 0.1, 0] });
      }
      const old = (t: Target) => Number(spent(t) || targeted(t));
      // First what threatens the player, last what should be spared
      const rank = (t: Target) => old(t) * 4 + (t.kind === "bomb" ? -1 : t.kind === "duck" && t.it.kind === "white" ? 2 : 0);
      const best = found.sort((a, b) => rank(a.target) - rank(b.target) || a.reach - b.reach)[0];
      return best && { ...best, again: Boolean(old(best.target)) };
    },
    /** Where a line meets the boss, if it does. Feels its way along the real shape. */
    meet(boss: Giant, from: Vec3, along: Vec3, slack: number) {
      const l = Math.hypot(...along);
      for (let t = 1; t < 160; ) {
        const at = from.map((v, i) => v + (along[i] / l) * t - boss.p[i]) as Vec3;
        const [x, y, z] = back(boss.m, at);
        const gap = duckShape(x / boss.size, y / boss.size, z / boss.size) * boss.size;
        if (gap < 0.1 + slack * t) return { reach: t, at };
        t += Math.max(gap * 0.7, 0.2);
      }
    },
    /** Fires at a target. The dart will reach it, wherever it moves in the meantime. */
    send(from: Vec3, target: Target, at: Vec3, along: Vec3, reach: number, worth: number) {
      let spot = back(target.it.m, at);
      if (target.kind === "duck") {
        // From the rough outline to the real surface: back out a little, then along the line until it touches.
        const way = back(target.it.m, along);
        const l = Math.hypot(...way);
        let t = -0.4;
        for (let i = 0; i < 28; i++) {
          const p = spot.map((v, k) => v + (way[k] / l) * t) as Vec3;
          const gap = target.it.kind === "crate" ? crateShape(...p) : duckShape(...p);
          if (gap < 0.006 || i === 27) {
            if (gap < 0.05) spot = p;
            break;
          }
          t += gap * 0.8;
        }
      }
      const dart: Dart = { p: [...from], from, v: [0, 0, 0], m: facing(along), size: 0.24, state: "flying", age: 0, seconds: Math.max(reach / (target.kind === "boss" ? 210 : 62), 0.12), target, spot, way: along, worth };
      darts.push(dart);
    },
    /** Fires into the blue. */
    waste(from: Vec3, along: Vec3) {
      const l = Math.hypot(...along);
      darts.push({ p: [...from], from, v: along.map((v, i) => (v / l) * 58 + (i === 1 ? 1.2 : 0)) as Vec3, m: facing(along), size: 0.24, state: "flying", age: 0, seconds: 0, target: null, spot: [0, 0, 0], way: along, worth: 0 });
    },
    step(world: World) {
      if (!world.dt) return;
      for (const g of gulls) soar(g, world);
      for (const d of darts) fly(d, world);
      for (let i = bombs.length - 1; i >= 0; i--) if (!plunge(bombs[i], world)) bombs.splice(i, 1);
      for (let i = gulls.length - 1; i >= 0; i--) {
        const g = gulls[i];
        const out = Math.abs(g.p[0]) > -g.p[2] * world.slope + 3 && Math.sign(g.p[0]) === Math.sign(Math.cos(g.heading));
        if ((out && !g.hit) || g.p[1] < -1.4 || g.p[2] > -6 || g.p[2] < -FAR - 22) gulls.splice(i, 1);
      }
      const alive = (t: Target) => (t.kind === "duck" ? fleet.ducks.includes(t.it) : t.kind === "gull" ? gulls.includes(t.it) : t.kind === "bomb" ? bombs.includes(t.it) : !t.it.gone);
      darts = darts.filter((d) => (d.target ? alive(d.target) : d.age < 13 && d.p[2] < -1 && d.p[2] > -75)).slice(-DARTS);
    },
  };
}
export type Range = ReturnType<typeof createRange>;
