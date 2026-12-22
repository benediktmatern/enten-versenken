"use client";

import { onRig, type Rig } from "./sound";

/**
 * The soundtrack. A sequencer composes it while it plays, so it can turn with the game at any sixteenth: a dark pulse
 * in the menu, a beat that grows with the series, half the tempo in hyperfocus, a storm for the boss.
 */
export type Scene = "title" | "play" | "hyper" | "boss" | "fallen" | "dazed" | "over";
type Part = {
  bpm: number;
  /** One bar in sixteenths, x for a hit and o for a soft one. Several bars take turns. */
  kick?: string[];
  snare?: string[];
  hat?: string[];
  /** Semitones above the root, from 0 to c. A dash holds the note. */
  bass?: string[];
  lead?: string[];
  /** How much dirt the bass carries, and how far its filter opens in hertz */
  drive?: number;
  open?: number;
  /** The drone below everything: loudness and brightness */
  drone: number;
  air: number;
  /** Chance of a digital error per sixteenth */
  errors: number;
  /** Root of each bar in semitones above E */
  roots: number[];
  siren?: boolean;
};

const DARK = [0, 0, 1, -2];
const PLAY: Part[] = [
  { bpm: 126, kick: ["x...x...x...x..."], hat: ["..x...x...x...x."], bass: ["0.00.00.0.00.030", "0.00.00.0.00.100"], drive: 3, open: 520, drone: 0.16, air: 260, errors: 0.02, roots: DARK },
  { bpm: 128, kick: ["x...x...x...x..o"], snare: ["....x.......x..."], hat: ["o.xoo.xoo.xoo.xo"], bass: ["0.00c00.0.00c030", "0.00c00.0.0730c0"], lead: ["0..7..c..7..3..1"], drive: 5, open: 900, drone: 0.17, air: 340, errors: 0.05, roots: DARK },
  { bpm: 132, kick: ["x..x..x.x..x..x.", "x...x..xx...x.x."], snare: ["....x.......x..o"], hat: ["xoxoxoxoxoxoxxxx"], bass: ["00c000c003c00170", "00c000c006c50130"], lead: ["07c307c107c307c1", "c730c731c730c736"], drive: 9, open: 1500, drone: 0.2, air: 460, errors: 0.1, roots: DARK },
];
const PARTS: Record<Exclude<Scene, "play">, Part> = {
  title: { bpm: 100, kick: ["x.....o.........", "x.....o...x....."], snare: ["................", "............x..."], hat: ["..o...o...o...o.", "..o...o...o.x.oo"], bass: ["0.0.0.0.0.0.0.0.", "0.0.0.0.0.3.1.0."], lead: ["0.....7.....8...", "7.....3.....1...", "0.....7.....c...", "d..c..8..7..3.1."], drive: 4, open: 620, drone: 0.2, air: 520, errors: 0.07, roots: DARK },
  hyper: { bpm: 128, kick: ["x.........x.....", "x.....x...x....."], snare: ["........x......."], hat: ["o...o...o...o.oo"], bass: ["0-------0-----1-", "0-------6-----5-"], lead: ["c.7.c.7.d.7.c.6."], drive: 14, open: 700, drone: 0.22, air: 900, errors: 0.24, roots: [0, 0, 1, 1] },
  boss: { bpm: 142, kick: ["x..x..x.x..x.x..", "x.x.x.x.x.xxxxxx"], snare: ["....x.......x...", "....x..o....x.xx"], hat: ["xoxxxoxxxoxxxoxx"], bass: ["0000060000001100", "0000060000006510"], lead: ["c...6...c...7...", "c.6.c.6.d.7.d.7."], drive: 22, open: 1900, drone: 0.24, air: 900, errors: 0.12, roots: [0, 0, 6, 1], siren: true },
  fallen: { bpm: 60, kick: ["x..............."], drone: 0.3, air: 300, errors: 0.16, roots: [-5] },
  dazed: { bpm: 84, kick: ["x......x..x.....", "x......o..x..o.."], snare: ["....x.......x..."], hat: ["o..o..o..o..o..o"], bass: ["0---.3--.1---...", "0---.6--.5---..."], lead: ["7.....3.....1..."], drive: 3, open: 420, drone: 0.22, air: 600, errors: 0.05, roots: [0, -1] },
  over: { bpm: 80, kick: ["x..............."], hat: ["....o.......o..."], lead: ["0...3...7...c...", "c...7...3...1..."], drone: 0.24, air: 620, errors: 0.05, roots: DARK },
};

const E1 = 41.2;
const pitch = (semitones: number) => E1 * 2 ** (semitones / 12);
const bar = (lines: string[] | undefined, n: number) => lines?.[n % lines.length] ?? "";

let rig: Rig | null = null;
let scene: Scene = "title";
let level = 0; // Climbs with the series, and with the wounds of the boss
let late = false;
let quiet = false;
let step = 0;
let next = 0;
let desk: ReturnType<typeof build> | null = null;

function build({ ctx, out }: Rig) {
  const gain = (value: number, to?: AudioNode) => {
    const g = ctx.createGain();
    g.gain.value = value;
    if (to) g.connect(to);
    return g;
  };
  const lowpass = (hertz: number, q: number, to: AudioNode) => {
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = hertz;
    f.Q.value = q;
    f.connect(to);
    return f;
  };
  const shaper = (bend: (x: number) => number, to: AudioNode) => {
    const s = ctx.createWaveShaper();
    s.curve = Float32Array.from({ length: 2048 }, (_, i) => bend(i / 1023.5 - 1));
    s.connect(to);
    return s;
  };
  const mix = gain(0.62, out);
  const belly = ctx.createBiquadFilter(); // Leaves the lowest octave to the kick, small speakers cannot play it anyway.
  belly.type = "lowshelf";
  belly.frequency.value = 110;
  belly.gain.value = -5;
  belly.connect(mix);
  const door = lowpass(18000, 0.5, belly); // Closes during a pause
  const pump = gain(1, door); // Makes room for every kick
  // A cold hall and an echo in dotted eighths
  const hall = ctx.createConvolver();
  const room = ctx.createBuffer(2, ctx.sampleRate * 2.4, ctx.sampleRate);
  for (const side of [0, 1]) {
    const data = room.getChannelData(side);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3.2;
  }
  hall.buffer = room;
  hall.connect(gain(0.5, door));
  const echo = ctx.createDelay(1.5);
  echo.delayTime.value = 0.35;
  const again = lowpass(2400, 0.7, gain(0.45, echo));
  echo.connect(again);
  echo.connect(gain(0.5, pump));
  // Eight steps instead of sixty-five thousand
  const crush = shaper((x) => Math.round(x * 4) / 4, gain(0.5, door));
  crush.connect(echo);
  const dirt = shaper((x) => Math.tanh(x * 1.6) * 0.8, pump);
  // The drone: two saws a hair apart, a fifth, and a sub
  const drone = gain(0, pump);
  const air = lowpass(300, 5, drone);
  const wow = gain(0); // Drunk, the pitch wavers.
  const wobble = ctx.createOscillator();
  wobble.frequency.value = 0.43;
  wobble.connect(wow);
  wobble.start();
  const voices = ([["sawtooth", 2, 0.22], ["sawtooth", 2.016, 0.22], ["sawtooth", 3, 0.13], ["sine", 1, 0.24]] as const).map(([type, ratio, loud]) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = E1 * ratio;
    wow.connect(o.detune);
    o.connect(gain(loud, type === "sine" ? drone : air));
    o.start();
    return { o, ratio };
  });
  const breath = ctx.createOscillator();
  breath.frequency.value = 0.11;
  breath.connect(gain(130, undefined)).connect(air.frequency);
  breath.start();
  const hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = hiss.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return { ctx, mix, door, pump, hall, echo, crush, dirt, drone, air, wow, voices, hiss };
}

/** A note or a noise with its own envelope */
function voice(to: AudioNode[], at: number, loud: number, seconds: number, rise = 0.003) {
  const g = desk!.ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(loud, at + rise);
  g.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  to.forEach((node) => g.connect(node));
  return g;
}
function osc(type: OscillatorType, from: number, to: number, at: number, seconds: number, into: AudioNode, slide = seconds) {
  const o = desk!.ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, at);
  if (to !== from) o.frequency.exponentialRampToValueAtTime(to, at + slide);
  desk!.wow.connect(o.detune);
  o.connect(into);
  o.start(at);
  o.stop(at + seconds);
  o.onended = () => desk?.wow.disconnect(o.detune);
}
function rush(type: BiquadFilterType, hertz: number, at: number, seconds: number, into: AudioNode, to = hertz) {
  const source = desk!.ctx.createBufferSource();
  source.buffer = desk!.hiss;
  source.loop = true;
  const f = desk!.ctx.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(hertz, at);
  f.frequency.exponentialRampToValueAtTime(to, at + seconds);
  source.connect(f).connect(into);
  source.start(at, Math.random() * 0.9);
  source.stop(at + seconds);
}

const play = {
  kick(at: number, loud: number) {
    osc("sine", 165, 44, at, 0.34, voice([desk!.door], at, loud, 0.34), 0.09);
    rush("highpass", 1800, at, 0.012, voice([desk!.door], at, loud * 0.3, 0.012, 0.001));
    const room = desk!.pump.gain;
    room.cancelScheduledValues(at);
    room.setValueAtTime(1 - 0.72 * loud, at);
    room.linearRampToValueAtTime(1, at + 0.2);
  },
  snare(at: number, loud: number) {
    rush("bandpass", 2600, at, 0.2, voice([desk!.door, desk!.hall], at, loud * 1.2, 0.2));
    osc("triangle", 240, 130, at, 0.12, voice([desk!.door], at, loud * 0.5, 0.12), 0.06);
  },
  hat: (at: number, loud: number) => rush("highpass", 8200, at, 0.045, voice([desk!.door], at, loud * 0.5, 0.045, 0.001)),
  bass(at: number, note: number, seconds: number, { drive = 4, open = 600 }: Part) {
    const { ctx, dirt } = desk!;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.Q.value = 9;
    const held = seconds > 0.3;
    f.frequency.setValueAtTime(open * (held ? 0.35 : 1.6), at);
    if (held) for (let i = 1; i <= 6; i++) f.frequency.linearRampToValueAtTime(open * (i % 2 ? 1.7 : 0.3), at + (seconds * i) / 6); // The growl of a held note
    else f.frequency.exponentialRampToValueAtTime(open * 0.25, at + seconds);
    const amp = voice([dirt], at, 0.15 + drive * 0.018, seconds + 0.02, 0.006);
    f.connect(amp);
    osc("sawtooth", pitch(note + 12), pitch(note + 12), at, seconds + 0.02, f);
    osc("square", pitch(note + 12) * 1.006, pitch(note + 12) * 1.006, at, seconds + 0.02, f);
  },
  lead: (at: number, note: number, loud: number) => osc("square", pitch(note + 36), pitch(note + 36), at, 0.13, voice([desk!.echo, desk!.hall], at, loud, 0.13)),
  /** Two notes that do not belong together */
  siren(at: number, root: number) {
    for (const n of [24, 30, 36.2]) osc("sawtooth", pitch(root + n), pitch(root + n + 1), at, 0.62, voice([desk!.hall, desk!.crush], at, 0.09, 0.62, 0.02));
  },
  /** The machine stumbles: one sample caught in a loop */
  error(at: number, length: number) {
    const count = [3, 4, 6, 8][Math.floor(Math.random() * 4)];
    const tone = pitch(24 + Math.floor(Math.random() * 40));
    const gap = length / count;
    for (let i = 0; i < count; i++) {
      const into = voice([desk!.crush], at + i * gap, 0.2, gap * 0.7, 0.001);
      if (count % 4) rush("bandpass", tone * 3, at + i * gap, gap * 0.7, into);
      else osc("square", tone * (i % 3 === 2 ? 2 : 1), tone * (i % 3 === 2 ? 2 : 1), at + i * gap, gap * 0.7, into);
    }
  },
  /** Marks every change of scene */
  impact(at: number) {
    osc("sine", 110, 27, at, 1.5, voice([desk!.door, desk!.hall], at, 0.7, 1.5), 0.7);
    rush("lowpass", 5200, at, 0.9, voice([desk!.door, desk!.hall], at, 0.3, 0.9), 160);
  },
};

const part = (): Part => (scene === "play" ? PLAY[level] : PARTS[scene]);
/** The angrier the boss, the faster */
const speed = () => part().bpm + (late ? 10 : 0) + (scene === "boss" ? level * 9 : 0);

function sixteenth(at: number) {
  const p = part();
  const [n, i] = [Math.floor(step / 16), step % 16];
  const length = 15 / p.bpm;
  const root = p.roots[n % p.roots.length];
  const loud = (c?: string) => (c === "x" ? 1 : c === "o" ? 0.42 : 0);
  if (!i) desk!.voices.forEach(({ o, ratio }) => o.frequency.setTargetAtTime(pitch(root) * ratio, at, 0.05));
  const [kick, snare, hat] = [p.kick, p.snare, p.hat].map((lines) => loud(bar(lines, n)[i]));
  if (kick) play.kick(at, kick * 0.62);
  if (snare) play.snare(at, snare * 0.5);
  // In a hurry every sixteenth ticks.
  if (hat || late) play.hat(at, Math.max(hat, late ? 0.8 : 0));
  const line = bar(p.bass, n);
  const note = parseInt(line[i], 13);
  if (note >= 0) {
    let hold = 1;
    while (line[i + hold] === "-") hold++;
    play.bass(at, root + note, length * hold * (hold > 1 ? 1 : 0.85), p);
  }
  const high = parseInt(bar(p.lead, n)[i], 14);
  if (high >= 0) play.lead(at, root + high, scene === "title" || scene === "over" ? 0.16 : 0.1);
  if (p.siren && i === 0 && n % 2 === 0) play.siren(at, root);
  if (late && i % 4 === 0) play.siren(at, root + 12);
  // Most bars end in a stumble.
  if (Math.random() < p.errors * (i > 11 ? 2.4 : 0.8)) play.error(at, length * (Math.random() < 0.3 ? 2 : 1));
}

function run() {
  if (!desk || desk.ctx.state !== "running") return;
  const now = desk.ctx.currentTime;
  if (next < now - 0.2) next = now + 0.05; // After a break
  while (next < now + 0.14) {
    sixteenth(next);
    step = (step + 1) % 256;
    next += 15 / speed();
  }
}

/** Sets the drone, the echo and the doors for the scene. */
function dress(soon = 0.4) {
  if (!desk) return;
  const p = part();
  const now = desk.ctx.currentTime;
  const glide = (param: AudioParam, value: number, time = soon) => param.setTargetAtTime(value, now, time);
  glide(desk.drone.gain, p.drone);
  glide(desk.air.frequency, p.air);
  glide(desk.echo.delayTime, 45 / p.bpm, 0.05);
  glide(desk.wow.gain, scene === "dazed" ? 85 : scene === "hyper" ? 14 : 3);
  glide(desk.door.frequency, quiet ? 260 : 18000, quiet ? 0.12 : 0.2);
  glide(desk.mix.gain, quiet ? 0.24 : scene === "title" || scene === "over" ? 0.9 : 0.62, 0.15);
}

onRig((r) => {
  rig = r;
  desk = build(rig);
  next = 0;
  dress(1.2);
  setInterval(run, 25);
});

export const music = {
  /** `heat` from 0 to 2 */
  turn(to: Scene, heat: number, hurry: boolean, pause: boolean) {
    const changed = to !== scene;
    [scene, level, late, quiet] = [to, heat, hurry, pause];
    if (changed) {
      step = 0;
      if (desk && desk.ctx.state === "running") {
        next = Math.max(next, desk.ctx.currentTime + 0.02);
        play.impact(next);
      }
    }
    dress(to === "fallen" ? 0.1 : 0.4);
  },
};
