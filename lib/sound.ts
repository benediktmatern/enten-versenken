"use client";

/** Every sound is made on the spot, so there is nothing to load. */
let ctx: AudioContext | null = null;
let out: GainNode;
let ears: BiquadFilterNode;
let hiss: AudioBuffer;
let muted = false;

export type Rig = { ctx: AudioContext; out: AudioNode };
const waiting: ((rig: Rig) => void)[] = [];
/** Calls back as soon as there is something to play on. */
export const onRig = (then: (rig: Rig) => void) => void (ctx ? then({ ctx, out }) : waiting.push(then));
const watchers = new Set<() => void>();
/** Browsers stay silent until the first click or key. */
export const silence = {
  subscribe(watcher: () => void) {
    watchers.add(watcher);
    return () => void watchers.delete(watcher);
  },
  now: () => !ctx || ctx.state !== "running",
};

function wake() {
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = muted ? 0 : 0.7;
    const limit = ctx.createDynamicsCompressor();
    ears = ctx.createBiquadFilter();
    ears.type = "lowpass";
    ears.frequency.value = 20000;
    out.connect(ears).connect(limit).connect(ctx.destination);
    hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    ctx.onstatechange = () => watchers.forEach((w) => w());
    waiting.splice(0).forEach((then) => then({ ctx: ctx!, out }));
  }
  if (!document.hidden) void ctx.resume();
}

/** Loudness that jumps up and dies away */
function swell(loud: number, at: number, seconds: number, rise = 0.002) {
  const g = ctx!.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(loud, at + rise);
  g.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  g.connect(out);
  return g;
}
function noise(type: BiquadFilterType, from: number, to: number, loud: number, seconds: number, wait = 0, rise?: number) {
  if (!ctx) return;
  const at = ctx.currentTime + wait;
  const source = ctx.createBufferSource();
  source.buffer = hiss;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + seconds);
  source.connect(filter).connect(swell(loud, at, seconds, rise));
  source.start(at, Math.random() * 0.4, seconds);
}
function tone(type: OscillatorType, pitch: number[], loud: number, seconds: number, wait = 0) {
  if (!ctx) return;
  const at = ctx.currentTime + wait;
  const o = ctx.createOscillator();
  o.type = type;
  pitch.forEach((f, i) => (i ? o.frequency.exponentialRampToValueAtTime(f, at + (seconds * i) / (pitch.length - 1)) : o.frequency.setValueAtTime(f, at)));
  o.connect(swell(loud, at, seconds, 0.008));
  o.start(at);
  o.stop(at + seconds);
}

export const sound = {
  wake,
  /** Nobody wants to hear a tab that is not there. */
  sleep: (on: boolean) => void (ctx && (on ? ctx.suspend() : ctx.resume())),
  mute(on: boolean) {
    muted = on;
    if (ctx) out.gain.value = on ? 0 : 0.7;
  },
  /** Spring and air: the blaster */
  pop() {
    noise("bandpass", 1500, 380, 0.75, 0.09);
    tone("triangle", [420, 150, 95], 0.5, 0.1);
    tone("sine", [2300, 1850], 0.05, 0.16, 0.02);
  },
  /** The suction cup lands. Every hit in a series sounds a little higher. */
  stick(distance: number, streak: number) {
    const loud = Math.min(12 / distance, 1);
    tone("sine", [260, 720], 0.45 * loud, 0.05);
    noise("lowpass", 1800, 500, 0.3 * loud, 0.05);
    const steps = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
    const note = 523 * 2 ** (steps[Math.min(Math.max(streak - 1, 0), 10)] / 12);
    tone("sine", [note, note], 0.16, 0.32, 0.03);
    tone("sine", [note * 2, note * 2], 0.05, 0.2, 0.03);
  },
  squawk(distance: number) {
    const loud = 0.16 * Math.min(14 / distance, 1);
    for (const wait of [0.04, 0.24]) tone("sawtooth", [980, 1420, 760], loud, 0.17, wait);
  },
  focus() {
    noise("bandpass", 260, 5200, 0.5, 0.55, 0, 0.45);
    tone("sine", [220, 55], 0.8, 0.9, 0.42);
  },
  unfocus() {
    noise("bandpass", 4200, 200, 0.4, 0.5);
    tone("triangle", [330, 110], 0.3, 0.45);
  },
  broken: () => tone("triangle", [300, 200], 0.18, 0.2),
  /** A second blaster is drawn and cocked. */
  akimbo() {
    noise("bandpass", 900, 2600, 0.35, 0.16, 0, 0.1);
    noise("bandpass", 1700, 1100, 0.45, 0.06, 0.16);
    noise("bandpass", 2700, 1500, 0.5, 0.07, 0.27);
  },
  /** The switch to three darts */
  burst: () => [0, 1, 2].forEach((i) => (noise("bandpass", 2200 + i * 500, 1500, 0.4, 0.045, i * 0.07), tone("triangle", [392 * 1.26 ** i, 392 * 1.26 ** i], 0.2, 0.14, i * 0.07))),
  /** The pointer finds a button. */
  blip: () => tone("square", [1480, 1480, 2220], 0.05, 0.05),
  /** A word of the title hits the water. */
  slam() {
    tone("sine", [190, 36], 0.9, 0.5);
    noise("lowpass", 3800, 160, 0.6, 0.4);
    for (let i = 0; i < 6; i++) tone("square", [240 + Math.random() * 3000, 200], 0.05, 0.03, i * 0.03);
  },
  /** A round begins. */
  go() {
    tone("sine", [150, 38], 0.9, 0.7);
    noise("lowpass", 1400, 120, 0.6, 0.5);
    [0, 7, 12].forEach((n, i) => tone("sawtooth", [220 * 2 ** (n / 12), 220 * 2 ** (n / 12)], 0.13, 0.26, i * 0.075));
  },
  /** Something very large comes up. */
  boss() {
    noise("lowpass", 90, 260, 1, 3.2, 0, 1.6);
    for (const wait of [0.5, 2]) {
      tone("sawtooth", [52, 78, 74, 49], 0.42, 1.3, wait);
      tone("sawtooth", [78.5, 117, 111, 73], 0.26, 1.3, wait);
    }
  },
  growl: () => [[96, 150, 70], [144, 226, 104]].forEach((pitch) => tone("sawtooth", pitch, 0.2, 0.55)),
  thunder() {
    const wait = 0.25 + Math.random() * 0.9;
    noise("lowpass", 1400, 60, 0.7, 2.6, wait, 0.03);
    noise("lowpass", 240, 45, 0.9, 3.4, wait + 0.25, 0.5);
  },
  thud(head: boolean) {
    tone("triangle", head ? [420, 190] : [210, 95], 0.42, 0.09);
    noise("lowpass", head ? 1900 : 900, 300, 0.25, 0.06);
  },
  /** A dart against armour, and the armour giving way */
  clang(left: number) {
    const f = left ? 1500 + left * 260 : 760;
    [1, 1.51, 2.24, 2.87].forEach((k, i) => tone("sine", [f * k, f * k * 0.985], 0.2 / (i + 1), left ? 0.28 : 0.7));
    noise("highpass", 4200, 2600, 0.24, 0.05);
  },
  gold: () => [0, 4, 7, 12, 16].forEach((n, i) => tone("triangle", [1047 * 2 ** (n / 12), 1047 * 2 ** (n / 12)], 0.17, 0.3, i * 0.055)),
  crate() {
    for (let i = 0; i < 7; i++) noise("bandpass", 1500 + Math.random() * 1500, 1200, 0.4, 0.05, i * 0.045);
    noise("bandpass", 2700, 1500, 0.5, 0.08, 0.36);
  },
  /** Not that one. */
  wrong: () => [0, 0.17].forEach((wait) => (tone("square", [155, 148], 0.17, 0.14, wait), tone("square", [220, 208], 0.11, 0.14, wait))),
  /** Something large leaves the hand, or rather the beak. */
  hurl() {
    noise("bandpass", 240, 1300, 0.55, 0.7, 0, 0.3);
    tone("sawtooth", [90, 210, 130], 0.24, 0.5);
    [0.5, 0.75, 1].forEach((wait) => tone("square", [880, 880], 0.055, 0.08, wait));
  },
  /** It hits the player. */
  struck() {
    tone("sine", [170, 30], 1, 0.7);
    noise("lowpass", 5200, 140, 0.9, 0.55);
    tone("sawtooth", [900, 180], 0.2, 0.35, 0.02);
  },
  /** The boss goes under, or comes up again. */
  surge: () => noise("lowpass", 420, 1500, 0.8, 1.5, 0, 0.55),
  /** As if heard through cotton wool */
  muffle: (on: boolean) => void (ctx && ears.frequency.setTargetAtTime(on ? 520 : 20000, ctx.currentTime, on ? 0.4 : 0.25)),
  dizzy: () => [0, 0.42, 0.84, 1.26].forEach((wait, i) => tone("sine", [420 - i * 50, 560 - i * 50, 330 - i * 50], 0.3, 0.5, wait)),
  /** All its air, let out at once */
  sunk() {
    tone("sawtooth", [620, 940, 410, 120, 38], 0.34, 2.6);
    noise("bandpass", 1900, 240, 0.4, 2.4, 0, 0.2);
    noise("lowpass", 1500, 90, 1, 2.8, 0.5, 0.25);
  },
  glitch() {
    for (let i = 0; i < 4; i++) {
      const f = 180 + Math.random() * 2600;
      tone("square", [f, f * (Math.random() < 0.5 ? 1 : 0.4)], 0.045, 0.02 + Math.random() * 0.035, i * 0.034 + Math.random() * 0.02);
    }
  },
  heartbeat() {
    tone("sine", [72, 42], 0.75, 0.16);
    tone("sine", [62, 38], 0.5, 0.18, 0.2);
  },
  empty: () => noise("highpass", 3200, 2400, 0.16, 0.04),
  reload() {
    noise("bandpass", 1700, 1100, 0.4, 0.07);
    noise("bandpass", 2600, 1500, 0.5, 0.08, 0.3);
  },
  /** The rubber duck complains, the farther away the quieter. */
  squeak(distance: number) {
    const loud = 0.3 * Math.min(12 / distance, 1);
    const high = 0.9 + Math.random() * 0.3;
    tone("triangle", [820, 1650, 1250].map((f) => f * high), loud, 0.13, 0.05);
    tone("triangle", [1300, 1750, 620].map((f) => f * high), loud, 0.24, 0.19);
  },
  splash: (power: number, distance: number) => noise("lowpass", 2600, 420, 0.34 * power * Math.min(12 / distance, 1), 0.6, 0, 0.03),
  tick: () => tone("sine", [980, 960], 0.14, 0.07),
  end: () => [392, 330, 262].forEach((f, i) => tone("triangle", [f, f], 0.26, 0.42, i * 0.2)),
};
