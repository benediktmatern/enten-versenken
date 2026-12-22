import { moonAt, sunAt } from "@/lib/sky/astro";
import type { Mood } from "@/lib/sky/modes";

type Vec3 = [number, number, number];
const { sin, cos, tan, sqrt, exp, max, min, abs, PI } = Math;
const DEGREE = PI / 180;
export const LENS = 0.92;

const smooth = (a: number, b: number, x: number) => {
  const t = min(1, max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const scale = (v: Vec3, k: number): Vec3 => [v[0] * k, v[1] * k, v[2] * k];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Colour of sunlight after its way through the air to an observer `height` km up. Same air as ATMOSPHERE_FRAG. */
function filtered(altitude: number, height: number): Vec3 {
  const ground = 6360;
  const r = ground + height;
  const low = altitude < 0 ? r * cos(altitude) : r;
  const open = smooth(ground - 5, ground + 1, low); // The Earth itself gets in the way
  if (!open) return [0, 0, 0];
  const length = -r * sin(altitude) + sqrt((r * sin(altitude)) ** 2 + 6420 ** 2 - r * r);
  const depth = [0, 0, 0];
  for (let i = 0; i < 40; i++) {
    const t = (length * (i + 0.5)) / 40;
    const h = max(sqrt(r * r + t * t + 2 * r * t * sin(altitude)) - ground, 0);
    depth[0] += exp(-h / 8);
    depth[1] += exp(-h / 1.2);
    depth[2] += max(0, 1 - abs(h - 25) / 15);
  }
  const step = length / 40;
  return [0.0058, 0.0135, 0.0331].map((air, i) => open * exp(-step * (air * depth[0] + 0.0044 * depth[1] + [0.00065, 0.00188, 0.000085][i] * depth[2]))) as Vec3;
}

/** How far the lens opens, by height of the sun in degrees. Eyes and film adapt the same way. */
const OPENING = [[-15, 400], [-12, 260], [-9, 100], [-6, 24], [-3, 5], [0, 1.0], [5, 0.6], [15, 0.52], [40, 0.42]];
function opening(degrees: number) {
  const i = OPENING.findIndex(([at]) => degrees < at);
  if (i === 0) return OPENING[0][1];
  if (i < 0) return OPENING.at(-1)![1];
  const [a, b] = [OPENING[i - 1], OPENING[i]];
  const t = (degrees - a[0]) / (b[0] - a[0]);
  return a[1] ** (1 - t) * b[1] ** t;
}

/** The heading of the camera. It faces the sun, and turns to the moon after dusk. */
export function heading(ms: number, lat: number, lon: number) {
  const sun = sunAt(ms, lat, lon);
  const moon = moonAt(ms, lat, lon);
  const lead = sun.altitude > -8 * DEGREE || moon.altitude < -1 * DEGREE ? "sun" : "moon";
  return { sun, moon, lead, azimuth: lead === "sun" ? sun.azimuth : moon.azimuth } as const;
}

/**
 * Places a disc of radius `r` in the picture, in screen heights from the horizon. The discs are drawn larger than
 * life, so their upper edge is what keeps time: it touches the horizon at the true moment of rising and setting.
 * High positions are drawn in a little so the sun stays inside the frame at noon in summer.
 */
function height(altitude: number, r: number) {
  const top = altitude / DEGREE + 0.833;
  return -r + 0.36 * (top > 0 ? 1 - exp(-top / 12) : top / 12);
}

export function lightFor(view: ReturnType<typeof heading>, yaw: number, mood: Mood, wide: number) {
  const { sun, moon } = view;
  const high = sun.altitude / DEGREE;
  const cap = wide * 0.3;
  const put = (azimuth: number, altitude: number, r: number) => {
    const side = Math.atan2(sin(azimuth - yaw), cos(azimuth - yaw));
    const y = height(altitude, r);
    const front = cos(side) > 0.05;
    const x = front ? tan(side) / LENS : 99 * Math.sign(side);
    const d: Vec3 = front ? [x * LENS, y * LENS, -1] : [sin(side), max(y, 0) * LENS, -cos(side)];
    return { x, y, r, dir: scale(d, 1 / sqrt(dot(d, d))) };
  };
  const sunR = min(0.15 - 0.105 * smooth(1, 24, high), cap);
  const moonR = min(0.12 - 0.045 * smooth(3, 35, moon.altitude / DEGREE), cap);
  const sunAtScreen = put(sun.azimuth, sun.altitude, sunR);
  const moonAtScreen = put(moon.azimuth, moon.altitude, moonR);

  // Direction of the sunlight as it falls on the visible face of the moon
  const real = (b: { altitude: number; azimuth: number }): Vec3 => [cos(b.altitude) * sin(b.azimuth), sin(b.altitude), -cos(b.altitude) * cos(b.azimuth)];
  const m = real(moon);
  const s = real(sun);
  const right: Vec3 = [cos(moon.azimuth), 0, sin(moon.azimuth)];
  const up: Vec3 = [-sin(moon.altitude) * sin(moon.azimuth), cos(moon.altitude), sin(moon.altitude) * cos(moon.azimuth)];
  const face: Vec3 = [dot(s, right), dot(s, up), -dot(s, m)];

  const night = 1 - smooth(-11, -4, high);
  const grey = smooth(0.35, 0.95, mood.deck);
  const open = opening(high);
  const bright = 20 * open;
  const moonUp = smooth(-1.5, 3, moon.altitude / DEGREE);
  const moonlight = bright * 0.00045 * moon.lit ** 1.3 * moonUp;
  const through = (1 - 0.97 * grey) * (1 - 0.92 * mood.fog); // What clouds let past
  const low = filtered(sun.altitude, 0);
  const disc = low.map((c) => (c / max(...low, 1e-6)) ** 0.8) as Vec3;
  const pale: Vec3 = [0.97, 0.98, 1];
  // Near the horizon the moon turns warm, like the sun.
  const warm = filtered(max(moon.altitude, 0), 0);
  const moonTint = pale.map((c, i) => c * (warm[i] / max(...warm, 1e-6)) ** 0.28) as Vec3;

  return {
    sun: sunAtScreen,
    moon: moonAtScreen,
    altitudes: [sun.altitude, moon.altitude],
    lean: moon.lean,
    face,
    night,
    sky: [bright, moonlight, 0.022 * smooth(4, 300, open)],
    /** Direct light at sea level, and higher up where clouds still catch it after sunset */
    sunLow: scale(low, bright * through),
    sunHigh: scale(filtered(sun.altitude, 5), bright),
    moonLow: scale(moonTint, moonlight * through),
    sunDisc: scale(disc, 1.7 + 4.5 * smooth(3, 22, high)),
    moonDisc: scale(moonTint, 0.4 + 0.75 * night),
    /** How strongly each mirrors in the sea */
    glint: [through * (1 - mood.fog) * (1 - 0.55 * smooth(8, 25, high)), through * moonUp * (0.25 + 0.75 * night)],
    /** Sunset film: the lower the sun and the clearer the air, the more the picture glows. */
    ember: smooth(-9, -2, high) * (1 - smooth(4, 13, high)) * (1 - 0.85 * grey) * (1 - mood.fog) * 0.8,
  };
}
export type Light = ReturnType<typeof lightFor>;
