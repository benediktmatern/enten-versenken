"use client";

import { useSyncExternalStore } from "react";
import type { Ocean, Strike } from "./ocean/engine";
import type { Kind } from "./ocean/float";
import { bring } from "./sky/modes";
import { sound } from "./sound";

/** "Enten versenken": the rules. Drawing, aiming and floating happen in lib/ocean. */
export const ROUND = 90; // Seconds
export const SHELLS = 8;
const RELOAD = 0.55;
/** Points by distance in metres. In the air they count double. */
export const WORTH = [
  { label: "Nah", upTo: 15, points: 5 },
  { label: "Mitte", upTo: 23, points: 10 },
  { label: "Weit", upTo: Infinity, points: 25 },
] as const;
export const GULL_POINTS = 20;
export const GOLD_POINTS = 100;
const STEEL_POINTS = 40;
const CRATE_POINTS = 10;
const BOMB_POINTS = 30; // For shooting down what the boss hurls
const PENALTY = 50; // For a rescue duck. It also costs the series.
/** Hits in a row, without a single miss: a second blaster, three darts per shot, hyperfocus */
export const AKIMBO = 3;
export const BURST = 5;
export const FOCUS = 7;
/** So many hits within one hyperfocus call the boss. */
export const BOSS = 15;
const BOSS_HEALTH = 150; // Darts. Those to the head count twice.
const BOSS_SECONDS = 42; // Until it has reached the player
const RAGE = [0.5, 0.2]; // Health at which it gets angrier
const HURL_GAP = [4.6, 3.3, 2.3]; // Seconds between two throws, by anger
const HURL_SECONDS = [1.9, 1.7, 1.5]; // How long they fly, at full speed
export const LIVES = 3; // So many of them end the fight
const BOSS_POINTS = 1000;
const DAZE = 10; // Seconds of drunken sight after the boss has sunk
const CROWD = 4; // Hyperfocus sends out so many times more targets.
const BURST_GAP = 0.055; // Seconds between the darts of a burst
const FOCUS_SECONDS = 8;
const FOCUS_MORE = 1.3; // Every further hit prolongs it
const worth = (rung: number) => (rung >= FOCUS ? 5 : rung >= BURST ? 3 : rung >= AKIMBO ? 2 : 1);
const BEST_KEY = "enten:best";

type Pop = { id: number; x: number; y: number; points: number; note: string; bad?: boolean };
/** What the crosshair shows for a moment: an ordinary hit, a special one, one that armour took, a wrong one */
export type Mark = "hit" | "prime" | "dent" | "wrong";
type State = {
  /** What the opening waits for, and whether its curtain has parted */
  loaded: { sea: boolean; sky: boolean; toys: boolean };
  open: boolean;
  phase: "title" | "playing" | "paused" | "over";
  seconds: number;
  score: number;
  /** Darts in the right and the left blaster */
  shells: readonly [number, number];
  akimbo: boolean;
  loading: boolean;
  /** Pulls of the trigger, how many of them hit something, and how many targets that were */
  shots: number;
  good: number;
  hits: number;
  best: number;
  record: boolean;
  pops: Pop[];
  /** Hits in a row, the longest such series, and what it multiplies points by */
  streak: number;
  /** The step on the ladder. Follows the streak, but falls back to the burst when hyperfocus runs out. */
  rung: number;
  longest: number;
  times: number;
  /** What is left of hyperfocus, from 0 to 1 */
  focus: number;
  /** Hits in this hyperfocus, on the way to the boss, and its health from 0 to 1 */
  prey: number;
  boss: number | null;
  /** How angry it is (0 to 2), how many of its throws the player can still take, and a number for each that got through */
  rage: number;
  lives: number;
  wound: number;
  mark: { id: number; kind: Mark } | null;
  /** Explains a kind of target when it shows up for the first time */
  hint: { id: number; title: string; note: string; bad: boolean } | null;
  /** Seconds of drunken sight left */
  daze: number;
  /** Goes up whenever the picture should shake */
  quake: number;
  banner: { id: number; title: string; note: string; bad?: boolean } | null;
};
const FULL = [SHELLS, 0] as const;
const fresh = { seconds: ROUND, score: 0, shells: FULL, akimbo: false, loading: false, shots: 0, good: 0, hits: 0, record: false, pops: [], streak: 0, rung: 0, longest: 0, times: 1, focus: 0, prey: 0, boss: null, rage: 0, lives: LIVES, wound: 0, mark: null, hint: null, daze: 0, quake: 0, banner: null };
let state: State = { loaded: { sea: false, sky: false, toys: false }, open: false, phase: "title", best: 0, ...fresh };
const server = state;
const listeners = new Set<() => void>();
const set = (change: Partial<State>) => {
  state = { ...state, ...change };
  listeners.forEach((l) => l());
};
export const useGame = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => state,
    () => server,
  );
export const phase = () => state.phase;

let left = ROUND;
let loaded = 0; // Seconds until the magazine is full again
let next = 0; // Seconds until another duck sets out
let serial = 0;
let focus = 0; // Seconds of hyperfocus left
let gulls = 0; // Seconds until another gull sets out
let pulse = 0; // Seconds until the next heartbeat
let zap = 0; // Seconds until the picture glitches again
let hand: 0 | 1 = 0; // Whose turn it is
let burst: { left: number; wait: number; hand: 0 | 1; slack: number; good: boolean; again: boolean } | null = null;
let fight: { health: number; seconds: number; end: null | "beaten" | "gone"; down: number; hurt: number; next: number; call: number; hurl: number; dive: number; plunge: number; under: number | null; side: number } | null = null;
/** For the picture: the boss */
export const boss = () => fight ? { up: Math.min(fight.seconds / 3.2, 1), near: Math.min(fight.seconds / BOSS_SECONDS, 1), down: fight.down, beaten: fight.end === "beaten", hurt: fight.hurt, dive: fight.dive, side: fight.side, rage: state.rage } : lurk > 0 && dive < 1 ? { up: Math.min(lurk / 2.6, 1), near: 0.32, down: dive, beaten: false, hurt: 0, dive: 0, side: 0, rage: 0 } : null;
let lurk = 0; // On the start screen the boss already looks over the horizon, for so many seconds,
let dive = 0; // and goes down when a round begins.
let daze = 0; // Seconds left
let haze = 0;
/** For the picture: how drunk it looks, from 0 to 1 */
export const tipsy = () => haze;
function sober() {
  daze = 0;
  sound.muffle(false);
}
/** For the picture: hyperfocus, how badly it glitches, and the heartbeat */
const mood: [number, number, number] = [0, 0, 0];
export const rush = () => mood;
/** How fast the world runs. The hand always keeps its own speed. */
export const pace = () => (1 - mood[0] * 0.65) * flow();
/** A hit stops the world for a few hundredths of a second. That is what makes it feel heavy. */
let halt = 0;
let rest = 0; // Until it may stop again. Bursts would make it stutter otherwise.
function stop(seconds: number) {
  if (rest > 0 && seconds < 0.1) return;
  halt = seconds;
  rest = seconds + 0.13;
}
export const flow = () => (halt > 0 ? 0.04 : 1);
/** Phones with a motor. Others ignore it. */
const buzz = (pattern: number | number[]) => {
  if (matchMedia("(pointer: coarse) and (prefers-reduced-motion: no-preference)").matches) navigator.vibrate?.(pattern);
};
let crate = 0; // Seconds until another crate may come
const known = new Set<Kind | "bomb">();
const HINTS: Record<Exclude<Kind, "plain"> | "bomb", { title: string; note: string; bad: boolean }> = {
  gold: { title: "Goldente", note: `${GOLD_POINTS} Punkte, aber schnell`, bad: false },
  steel: { title: "Panzerente", note: "Hält drei Pfeile aus", bad: false },
  white: { title: "Rettungsente", note: `Nicht schießen: −${PENALTY}, Serie weg`, bad: true },
  crate: { title: "Munitionskiste", note: "Treffen lädt sofort nach", bad: false },
  bomb: { title: "Wurfente", note: "Abschießen, bevor sie einschlägt", bad: true },
};
function explain(what: keyof typeof HINTS) {
  if (known.has(what)) return;
  known.add(what);
  set({ hint: { id: ++serial, ...HINTS[what] } });
}
export const drum = () => ({ shells: state.shells, akimbo: state.akimbo && state.phase !== "title", loading: state.loading ? 1 - Math.max(loaded, 0) / RELOAD : 0 });

export function start() {
  sound.wake();
  sound.go();
  left = ROUND;
  next = loaded = focus = gulls = hand = halt = rest = 0;
  crate = 10;
  burst = fight = null;
  sober();
  bring("calm");
  set({ phase: "playing", ...fresh, banner: { id: ++serial, title: "Feuer frei", note: `${ROUND} Sekunden` } });
}
export const arrive = (what: keyof State["loaded"]) => state.loaded[what] || set({ loaded: { ...state.loaded, [what]: true } });
export const unveil = () => state.open || set({ open: true });
/** The title has landed: the picture shakes and falls apart for a moment. */
export function rattle() {
  if (state.phase !== "title" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  mood[0] = mood[1] = 1;
  set({ quake: state.quake + 1 });
}
/** For reduced motion: the boss is simply there. */
export const appear = () => void (lurk = 9);
export const pause = () => state.phase === "playing" && set({ phase: "paused" });
export const resume = () => state.phase === "paused" && set({ phase: "playing" });
export const quit = () => {
  focus = 0;
  burst = fight = null;
  lurk = dive = 0;
  sober();
  bring("calm");
  set({ phase: "title", focus: 0, boss: null, daze: 0 });
};

export function reload() {
  if (state.phase !== "playing" || state.loading || burst || state.shells[0] + state.shells[1] === SHELLS * (state.akimbo ? 2 : 1)) return;
  loaded = RELOAD;
  sound.reload();
  set({ loading: true });
}

/** A miss takes everything away again. Of two blasters the fuller one stays. */
function lose(): Partial<State> {
  if (focus) {
    sound.unfocus();
    mood[1] = 1;
  } else if (state.rung >= AKIMBO) sound.broken();
  focus = 0;
  hand = 0;
  return { streak: 0, rung: 0, times: 1, focus: 0, prey: 0, akimbo: false, shells: [Math.max(...state.shells), 0] };
}

/** One more target. Climbs the ladder. */
function gain() {
  const [before, rung] = [state.rung, state.rung + 1];
  const streak = state.streak + 1;
  const change: Partial<State> = { streak, rung, longest: Math.max(state.longest, streak), times: worth(rung) };
  const cheer = (title: string, note: string) => (change.banner = { id: ++serial, title, note });
  const reached = (step: number) => before < step && rung >= step;
  if (reached(AKIMBO)) {
    cheer("Akimbo", "Zwei Blaster, Punkte ×2");
    change.akimbo = true;
    change.shells = [state.shells[0], SHELLS];
    sound.akimbo();
  }
  if (reached(BURST)) {
    cheer("Dreierstoß", "Drei Pfeile pro Schuss, Punkte ×3");
    sound.burst();
  }
  if (reached(FOCUS)) {
    cheer("Hyperfokus", "Zeitlupe, Punkte ×5");
    focus = FOCUS_SECONDS;
    pulse = 0;
    zap = 0.7;
    mood[1] = 1;
    change.focus = 1;
    sound.focus();
  } else if (focus) {
    focus = Math.min(focus + FOCUS_MORE, FOCUS_SECONDS);
    if (!fight) change.prey = state.prey + 1;
    mood[1] = Math.max(mood[1], 0.55);
    sound.glitch();
  }
  set(change);
  if (state.prey >= BOSS && !fight) summon();
}

/** Night falls and a storm comes up. The clock of the round stands still and hyperfocus stays on until one of the two has won. */
function summon() {
  fight = { health: BOSS_HEALTH, seconds: 0, end: null, down: 0, hurt: 0, next: 4, call: 3, hurl: 5, dive: 0, plunge: 11, under: null, side: 0 };
  mood[1] = 1;
  sound.boss();
  bring("boss");
  set({ boss: 1, rage: 0, lives: LIVES, quake: state.quake + 1, banner: { id: ++serial, title: "Riesenente", note: "Auf den Kopf zählt doppelt" } });
}

function brawl(ocean: Ocean, dt: number) {
  if (!fight) return;
  fight.seconds += dt;
  fight.hurt *= Math.exp(-9 * dt);
  if (fight.end) {
    fight.down += dt / 3.4;
    if (fight.down < 1) return;
    const won = fight.end === "beaten";
    fight = null;
    bring("calm");
    if (!won) return set({ boss: null, prey: 0 });
    // Victory goes to the head.
    daze = DAZE;
    sound.dizzy();
    sound.muffle(true);
    return set({ boss: null, prey: 0, daze: DAZE, banner: { id: ++serial, title: "Benebelt", note: `${DAZE} Sekunden Schlagseite` } });
  }
  focus = FOCUS_SECONDS;
  if (fight.under !== null) {
    // Under water it changes sides, and comes up again with a throw.
    const before = fight.under;
    const t = (fight.under += dt);
    const ease = (v: number) => v * v * (3 - 2 * v);
    fight.dive = t < 0.9 ? ease(t / 0.9) : t < 1.9 ? 1 : 1 - ease(Math.min((t - 1.9) / 0.9, 1));
    if (before < 1.1 && t >= 1.1) fight.side = (fight.side ? -Math.sign(fight.side) : Math.random() < 0.5 ? -1 : 1) * (0.45 + Math.random() * 0.55);
    if (before < 1.9 && t >= 1.9) sound.surge();
    if (t >= 2.8) {
      fight.under = null;
      fight.dive = 0;
      fight.plunge = 9 + Math.random() * 4;
      fight.hurl = 0.25;
    }
  } else {
    if ((fight.next -= dt) < 0) {
      fight.next = (1.1 + Math.random() * 0.8) * (1 - state.rage * 0.2);
      ocean.spit();
    }
    if ((fight.hurl -= dt) < 0) {
      fight.hurl = HURL_GAP[state.rage] + Math.random();
      ocean.hurl(HURL_SECONDS[state.rage]);
      sound.hurl();
      explain("bomb");
    }
    if ((fight.plunge -= dt) < 0 && fight.seconds < BOSS_SECONDS - 5) submerge();
  }
  if ((fight.call -= dt) < 0) {
    fight.call = 4 + Math.random() * 3;
    sound.growl();
  }
  if (fight.seconds < BOSS_SECONDS) return;
  // It has got through.
  fight.end = "gone";
  sound.sunk();
  set({ ...lose(), boss: 0, quake: state.quake + 1, banner: { id: ++serial, title: "Entkommen", note: "Die Riesenente taucht ab", bad: true } });
}

function submerge() {
  if (!fight || fight.under !== null) return;
  fight.under = 0;
  sound.surge();
}

/** Something the boss hurled has got through. */
export function struck() {
  if (state.phase !== "playing" || !fight || fight.end) return;
  const lives = state.lives - 1;
  mood[1] = 1;
  stop(0.12);
  sound.struck();
  buzz([90, 50, 180]);
  burst = null;
  const change = { lives, wound: state.wound + 1, quake: state.quake + 1 };
  if (lives > 0) {
    // It knocks the darts out of the blasters.
    loaded = RELOAD * 2;
    return set({ ...change, shells: [0, 0], loading: true, banner: { id: ++serial, title: "Getroffen", note: lives > 1 ? `Noch ${lives} Leben` : "Letztes Leben" } });
  }
  fight.end = "gone";
  sound.sunk();
  set({ ...lose(), ...change, boss: 0, banner: { id: ++serial, title: "Erledigt", note: "Die Riesenente taucht ab", bad: true } });
}

/** Pulls the trigger at x, y (0 to 1). Says whether the blaster went off. */
export function fire(ocean: Ocean, x: number, y: number, slack: number) {
  if (state.phase !== "playing" || state.loading || burst) return false;
  if (!state.shells[0] && !state.shells[1]) {
    sound.empty();
    return false;
  }
  ocean.point(x, y);
  // The hands take turns, as long as both have darts.
  const which = state.shells[hand] ? hand : ((1 - hand) as 0 | 1);
  hand = state.akimbo ? ((1 - which) as 0 | 1) : 0;
  const shells: [number, number] = [...state.shells];
  shells[which]--; // A burst costs one dart, too.
  set({ shells, shots: state.shots + 1 });
  burst = { left: state.rung >= BURST ? 3 : 1, wait: 0, hand: which, slack, good: false, again: false };
  volley(ocean, 0);
  return true;
}

/** Sends the darts of a shot, one after the other, to wherever the crosshair is by then. */
function volley(ocean: Ocean, dt: number) {
  if (!burst || (burst.wait -= dt) > 0) return;
  const { x, y } = ocean.look;
  sound.pop();
  buzz(12);
  // After the first dart the blaster shakes, so the others also catch what is right next to it.
  // Hyperfocus lends a hand, because the glitches move what one aims at.
  const result = ocean.shoot(x, y, burst.slack + (dt ? 0.012 : 0) + (focus ? 0.012 : 0), { hit: worth(state.rung + 1), hand: burst.hand });
  if (result === "white") {
    // One wrong target is as bad as a miss.
    burst = null;
    return fight && !fight.end ? undefined : set(lose());
  }
  if (result === "boss" || result === "dent") burst.good = true;
  if (result === "hit") {
    burst.good = true;
    gain();
  }
  if (result === "again") burst.again = true;
  burst.wait = BURST_GAP;
  if (--burst.left) return;
  // Only when no dart finds anything is it a miss. Hitting a sinking duck again changes nothing.
  const { good, again } = burst;
  burst = null;
  if (good) set({ good: state.good + 1 });
  else if (fight && !fight.end) return; // Nobody loses the series while the boss is there.
  else if (again) set({ shots: state.shots - 1 });
  else set(lose());
}

/** A dart has arrived. */
export function strike({ kind, what = "plain", left: more = 0, distance, air, head, x, y, worth: times }: Strike) {
  if (state.phase !== "playing") return;
  const mark = (is: Mark) => ({ id: ++serial, kind: is });
  const pop = (points: number, note: string, bad = false) => [...state.pops.slice(-7), { id: ++serial, x, y, points, note, bad }];
  if (kind === "boss") {
    if (!fight || fight.end) return;
    fight.health -= head ? 2 : 1;
    fight.hurt = Math.min(fight.hurt + (head ? 0.5 : 0.25), 1);
    sound.thud(Boolean(head));
    if (head) stop(0.025);
    buzz(head ? 25 : 12);
    if (fight.health > 0) {
      const health = fight.health / BOSS_HEALTH;
      const rage = RAGE.filter((v) => health <= v).length;
      const change: Partial<State> = { boss: health, mark: mark(head ? "prime" : "hit") };
      if (rage > state.rage) {
        submerge();
        mood[1] = 1;
        sound.boss();
        return set({ ...change, rage, quake: state.quake + 1, banner: { id: ++serial, title: rage > 1 ? "Raserei" : "Wütend", note: rage > 1 ? "Jetzt wirft sie ohne Pause" : "Sie taucht ab und wirft schneller" } });
      }
      return set(change);
    }
    // With the boss, hyperfocus and the whole series end.
    fight.end = "beaten";
    mood[1] = 1;
    focus = 0;
    stop(0.3);
    buzz([60, 40, 60, 40, 240]);
    sound.sunk();
    return set({
      ...lose(),
      mark: mark("prime"),
      boss: 0,
      hits: state.hits + 1,
      score: state.score + BOSS_POINTS,
      quake: state.quake + 1,
      banner: { id: ++serial, title: "Versenkt", note: `+${BOSS_POINTS} Punkte` },
    });
  }
  if (what === "white") {
    sound.wrong();
    buzz([40, 40, 40]);
    return set({ score: Math.max(state.score - PENALTY, 0), mark: mark("wrong"), pops: pop(-PENALTY, "Rettungsente", true) });
  }
  if (more > 0) {
    sound.clang(more);
    stop(0.03);
    buzz(20);
    return set({ mark: mark("dent") });
  }
  const prime = what === "gold" || what === "crate" || what === "steel" || kind === "bomb";
  stop(prime ? 0.09 : 0.045);
  buzz(prime ? 45 : 25);
  const refill: Partial<State> = what === "crate" ? { shells: [SHELLS, state.akimbo ? SHELLS : 0], loading: false } : {};
  if (what === "crate") {
    loaded = 0;
    sound.crate();
  }
  if (what === "gold") sound.gold();
  if (what === "steel") sound.clang(0);
  const base = kind === "gull" ? GULL_POINTS : kind === "bomb" ? BOMB_POINTS : what === "gold" ? GOLD_POINTS : what === "steel" ? STEEL_POINTS : what === "crate" ? CRATE_POINTS : WORTH.find((w) => distance < w.upTo)!.points * (air ? 2 : 1);
  const points = base * times;
  if (kind === "gull") sound.squawk(distance);
  else sound.squeak(distance);
  sound.stick(distance, state.streak);
  const note = [kind === "gull" ? "Möwe" : kind === "bomb" ? "Abgefangen" : what === "gold" ? "Gold" : what === "steel" ? "Geknackt" : what === "crate" ? "Voll geladen" : air ? "Im Flug" : "", times > 1 ? `×${times}` : ""].filter(Boolean).join(" ");
  set({ score: state.score + points, hits: state.hits + 1, mark: mark(prime ? "prime" : "hit"), pops: pop(points, note), ...refill });
}

/** What comes next. Rescue ducks never jump out of the water, so nobody hits one by surprise. */
function pick(ocean: Ocean, jumps: boolean): Kind {
  if (state.phase !== "playing" || fight) return "plain";
  const age = ROUND - left;
  if (crate <= 0 && state.shells[0] + state.shells[1] <= SHELLS * (state.akimbo ? 1 : 0.5) && !ocean.count("crate")) {
    crate = 16;
    return "crate";
  }
  const luck = Math.random();
  if (luck < 0.06) return age > 5 && !ocean.count("gold") ? "gold" : "plain";
  if (luck < 0.17) return age > 9 && ocean.count("steel") < 3 ? "steel" : "plain";
  if (luck < 0.31) return !jumps && age > 14 && ocean.count("white") < 2 ? "white" : "plain";
  return "plain";
}

/** Runs the round. `dt` is the real time since the last frame, in seconds. */
export function tick(ocean: Ocean, dt: number) {
  halt -= dt;
  rest -= dt;
  crate -= dt;
  const playing = state.phase === "playing";
  const deep = playing && focus > 0;
  mood[0] += (Number(deep) - mood[0]) * (1 - Math.exp(-6 * dt));
  mood[1] *= Math.exp(-5.5 * dt);
  mood[2] *= Math.exp(-4 * dt);
  haze += (Number(playing && daze > 0) - haze) * (1 - Math.exp(-2.2 * dt));
  const world = dt * pace();

  // Slow motion must not run out of targets. Only the boss gets some room.
  const crowd = deep && !fight ? CROWD : 1;
  next -= deep ? dt * crowd : world;
  gulls -= deep ? dt * crowd : world;
  const heat = playing ? 1 - left / ROUND : 0; // The later, the more ducks and the faster
  if (next < 0 && ocean.count() < (playing ? (5 + heat * 4) * crowd : 4)) {
    // Swimming in from the side takes too long in slow motion, so most come up from below.
    const below = deep && Math.random() < 0.7;
    const leaps = playing && Math.random() < 0.22 + heat * 0.18;
    const kind = pick(ocean, below || leaps);
    if (below) ocean.burst(1.15 + heat * 0.9, kind);
    else ocean.spawn(leaps, playing ? 1.15 + heat * 0.9 : 0.7, kind);
    if (kind !== "plain") explain(kind);
    next = playing ? 0.35 + Math.random() * (1.1 - heat * 0.6) : 1.5;
  }
  if (gulls < 0) {
    ocean.release(playing ? (2 + heat * 2.5) * (crowd > 1 ? 3 : 1) : 3);
    gulls = playing ? 1 + Math.random() * 2 : 2;
  }
  if (state.phase === "title" && state.open) {
    lurk += dt;
    // On the start screen the picture fails every few seconds.
    if ((zap -= dt) < 0) {
      if (lurk > 5) {
        mood[0] = 0.95;
        mood[1] = 0.9;
        sound.glitch();
      }
      zap = 3.5 + Math.random() * 5;
    }
  }
  if (playing && lurk && (dive += dt / 1.5) >= 1) lurk = dive = 0;
  if (!playing) return;
  volley(ocean, dt);
  brawl(ocean, dt);
  if (daze > 0) {
    daze -= dt;
    if (daze <= 0) sober();
    const rest = Math.max(Math.ceil(daze), 0);
    if (rest !== state.daze) set({ daze: rest });
  }

  if (loaded > 0 && (loaded -= dt) <= 0) set({ shells: [SHELLS, state.akimbo ? SHELLS : 0], loading: false });
  if (focus > 0) {
    if (!fight) focus -= dt;
    if ((pulse -= dt) <= 0) {
      pulse = 0.86;
      mood[2] = 1;
      sound.heartbeat();
    }
    if ((zap -= dt) <= 0) {
      zap = 0.35 + Math.random() * 1.1;
      mood[1] = Math.max(mood[1], 0.35 + Math.random() * 0.5);
      sound.glitch();
    }
    if (focus <= 0) {
      // Time is up, but nothing was missed: back to the burst, two hits away from the next hyperfocus.
      focus = 0;
      mood[1] = 1;
      sound.unfocus();
      set({ rung: BURST, times: worth(BURST), focus: 0, prey: 0 });
    }
    else if (Math.abs(state.focus - focus / FOCUS_SECONDS) > 0.02) set({ focus: focus / FOCUS_SECONDS });
  }
  if (!fight) left -= dt; // Real time, even in slow motion. Otherwise good players would never finish.
  const seconds = Math.max(Math.ceil(left), 0);
  if (seconds === state.seconds) return;
  if (seconds) {
    if (seconds <= 5) sound.tick();
    return set({ seconds });
  }
  sound.end();
  sober();
  focus = 0;
  burst = null;
  const record = state.score > state.best;
  if (record)
    try {
      localStorage.setItem(BEST_KEY, String(state.score));
    } catch {}
  set({ phase: "over", seconds: 0, focus: 0, daze: 0, record, best: Math.max(state.best, state.score) });
}

export function recall() {
  try {
    set({ best: Number(localStorage.getItem(BEST_KEY)) || 0 });
  } catch {}
}
