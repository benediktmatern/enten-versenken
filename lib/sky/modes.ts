/** What the weather means for the picture. Everything from 0 to 1, except visibility and wind. */
export type Mood = { deck: number; high: number; rain: number; snow: number; fog: number; /** Kilometres */ visibility: number; storm: number; /** Metres per second, and the compass direction it comes from */ wind: number; windFrom: number };
type Sky = { ms: number; mood: Mood };

/** The sea lies off Singapore, where the sun stands high at noon. */
const PLACE = { lat: 1.3, lon: 103.8 };
const HOUR = 36e5;
const DAY = 24 * HOUR;
const NOON = Date.UTC(2026, 11, 22, 5); // 13:00 there
const NIGHT = Date.UTC(2026, 11, 22, 19, 16); // 03:16, with an almost full moon
const GLIDE = 5; // Seconds from one mode to the other

const about = (middle: number, spread: number) => middle + (Math.random() * 2 - 1) * spread;
/** Every mode has its weather. It never turns out quite the same twice. */
const MODES = {
  /** A clear day */
  calm: (): Sky => ({ ms: about(NOON, 0.75 * HOUR), mood: { deck: about(0.06, 0.06), high: about(0.15, 0.15), rain: 0, snow: 0, fog: 0, visibility: about(24, 6), storm: 0, wind: about(3.5, 1.5), windFrom: about(250, 40) } }),
  /** The boss brings a thunderstorm at night. */
  boss: (): Sky => ({ ms: about(NIGHT, 0.5 * HOUR), mood: { deck: about(0.95, 0.05), high: 0, rain: about(0.85, 0.15), snow: 0, fog: 0, visibility: about(8, 1.5), storm: 1, wind: about(14, 2), windFrom: about(250, 40) } }),
};

let to = MODES.calm();
let from = to.ms;
let ms = to.ms;
let gone = GLIDE;

/** Changes the sky. The hours in between race past, always forwards. The engine eases the weather. */
export function bring(mode: keyof typeof MODES) {
  to = MODES[mode]();
  from = ms > NOON + DAY / 2 && mode === "boss" ? ms - DAY : ms; // Another day like this one
  if (to.ms < from - 6 * HOUR) to.ms += DAY;
  gone = matchMedia("(prefers-reduced-motion: reduce)").matches ? GLIDE : 0;
}

/** The sky `dt` seconds later */
export function sky(dt: number) {
  gone = Math.min(gone + dt, GLIDE);
  const t = gone / GLIDE;
  ms = from + (to.ms - from) * t * t * (3 - 2 * t);
  return { ...PLACE, ms, mood: to.mood };
}
