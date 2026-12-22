"use client";

/**
 * Torn pictures. The lettering is cut into strips and blocks that slip sideways, come apart into red, green and blue and
 * let the background through. Live SVG filters do that to whatever is on the page, so nothing has to be copied.
 * Around large lettering the same happens to the sea behind it: see `zones` and GLITCH_FRAG in lib/ocean/shaders.ts.
 */

/** How far strips may slip, as a share of the element's width. Each step has several patterns to switch between. */
export const REACHES = [0.025, 0.06, 0.13, 0.28, 0.6];
export const PATTERNS = 3;
export const STRIPS = 9;
const BEAT = 52; // Milliseconds between two patterns

const calm = () => typeof matchMedia === "undefined" || matchMedia("(prefers-reduced-motion: reduce)").matches;
const torn = new Map<HTMLElement, { until: number; reach: number; hold: number }>();
let timer = 0;

/** New strips: where, how high, how far aside (red channel), how much is left of them (blue channel) */
function shuffle(reach: number, pattern: number) {
  const filter = document.getElementById(`tear-${reach}-${pattern}`);
  filter?.querySelectorAll("[data-strip]").forEach((strip, i) => {
    const block = i % 3 === 2;
    const high = block ? 0.08 + Math.random() * 0.3 : 0.015 + Math.random() ** 2.4 * 0.34;
    const wide = block ? 0.05 + Math.random() * 0.3 : 2;
    const aside = Math.random() < 0.22 ? 0.5 : Math.random() < 0.5 ? Math.random() * 0.34 : 1 - Math.random() * 0.34;
    const left = [1, 1, 0.75, 0.45, 0.2, 0][Math.floor(Math.random() * 6)];
    strip.setAttribute("x", String(block ? Math.random() * 1.1 - 0.15 : -0.5));
    strip.setAttribute("y", String(Math.random() * 1.2 - 0.15));
    strip.setAttribute("width", String(wide));
    strip.setAttribute("height", String(high));
    strip.setAttribute("flood-color", `rgb(${Math.round(aside * 255)},128,${Math.round(left * 255)})`);
  });
}

function beat() {
  const now = performance.now();
  const used = new Set<string>();
  for (const [el, state] of torn) {
    if (now > state.until || !el.isConnected) {
      el.style.filter = "";
      torn.delete(el);
      continue;
    }
    if (state.hold-- > 0) continue; // Sometimes it hangs.
    state.hold = Math.random() < 0.3 ? 2 : 0;
    // Another filter every time. Changing one in place does not reach the screen in every browser.
    const pattern = Math.floor(Math.random() * PATTERNS);
    const name = `tear-${state.reach}-${pattern}`;
    if (!used.has(name)) shuffle(state.reach, pattern);
    used.add(name);
    el.style.filter = Math.random() < 0.12 ? "" : `url(#${name})`;
  }
  timer = torn.size ? window.setTimeout(beat, BEAT) : 0;
}

/** Tears an element for some milliseconds. `power` 1 moves strips by about the height of a letter. */
export function tear(el: HTMLElement | null, milliseconds: number, power = 1) {
  if (!el || calm()) return;
  const wanted = (parseFloat(getComputedStyle(el).fontSize) * power) / Math.max(el.offsetWidth, 1);
  let reach = 0;
  while (reach < REACHES.length - 1 && REACHES[reach] < wanted * 0.8) reach++;
  torn.set(el, { until: Math.max(performance.now() + milliseconds, torn.get(el)?.until ?? 0), reach, hold: 0 });
  if (!timer) beat();
}

/** Everything on the interface fails at once, together with the picture. */
export function jolt(power: number) {
  document.querySelectorAll<HTMLElement>(".plate").forEach((el) => Math.random() < 0.3 + power * 0.7 && tear(el, 120 + Math.random() * 260 * power, 1.4 * power));
}

const broken = new Map<HTMLElement, { until: number; power: number }>();
/** The sea behind an element breaks, too. */
export function crack(el: HTMLElement | null, milliseconds: number, power: number) {
  if (el && !calm()) broken.set(el, { until: performance.now() + milliseconds, power });
}
export type Zone = { x: number; y: number; w: number; h: number; power: number };
/** Where the picture is broken right now: middle and half the size, from 0 to 1, y pointing up */
export function zones(): Zone[] {
  const now = performance.now();
  const found: Zone[] = [];
  for (const [el, { until, power }] of broken) {
    if (now > until || !el.isConnected) {
      broken.delete(el);
      continue;
    }
    const r = el.getBoundingClientRect();
    found.push({ x: (r.left + r.width / 2) / innerWidth, y: 1 - (r.top + r.height / 2) / innerHeight, w: r.width / 2 / innerWidth, h: r.height / 2 / innerHeight, power });
  }
  return found.slice(-3);
}
