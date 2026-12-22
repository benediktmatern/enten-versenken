"use client";

import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { crack, PATTERNS, REACHES, STRIPS, tear } from "@/lib/tear";

const JUNK = "ABCDEFGHKLMNPRSTVXZ0123456789/\\<>#%&*+=";
const DIGITS = "0123456789";
const any = (from: string) => from[Math.floor(Math.random() * from.length)];
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Text that has to be decoded first. Every character runs through junk until it locks in, from left to right.
 * `restless` text loses a few characters again every now and then. The typeface gives every character the same width,
 * so nothing ever moves.
 */
export function useScramble(text: string, { delay = 0, pace = 34, restless = false }: { delay?: number; pace?: number; restless?: boolean } = {}) {
  const [shown, show] = useState(text);
  useLayoutEffect(() => {
    if (calm()) return show(text);
    const junk = /^\d+$/.test(text) ? DIGITS : JUNK;
    const letters = [...text];
    const locks = letters.map((_, i) => delay * 1000 + 90 + i * pace + Math.random() * 130);
    const mess = (locked: (i: number) => boolean) => letters.map((c, i) => (c === " " || locked(i) ? c : any(junk))).join("");
    const born = performance.now();
    show(mess(() => false));
    let timer = 0;
    const decode = () => {
      const age = performance.now() - born;
      show(mess((i) => age > locks[i]));
      if (age > Math.max(...locks)) {
        if (restless) timer = window.setTimeout(slip, 1200 + Math.random() * 3200);
      } else timer = window.setTimeout(decode, 38);
    };
    let left = 0;
    let lost: number[] = [];
    const slip = () => {
      if (!left) {
        left = 5 + Math.floor(Math.random() * 6);
        lost = letters.map((_, i) => i).filter(() => Math.random() < 0.34);
      }
      const over = !--left;
      show(over ? text : mess((i) => !lost.includes(i)));
      timer = window.setTimeout(slip, over ? 1500 + Math.random() * 4200 : 42);
    };
    timer = window.setTimeout(decode, 38);
    return () => clearTimeout(timer);
  }, [text, delay, pace, restless]);
  return shown;
}

/** Tears an element whenever `on` changes, and every now and then if it is restless. Wild ones hardly ever rest. */
export function useTear(on: unknown, { restless = false, wild = false, power = 1, delay = 0 }: { restless?: boolean; wild?: boolean; power?: number; delay?: number } = {}) {
  const spot = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let timer = 0;
    const again = () => {
      tear(spot.current, wild ? 160 + Math.random() * 420 : 90 + Math.random() ** 2 * 420, power * (0.5 + Math.random()));
      if (wild || restless) timer = window.setTimeout(again, wild ? 260 + Math.random() * 520 : 1100 + Math.random() * 3600);
    };
    timer = window.setTimeout(again, delay * 1000);
    return () => clearTimeout(timer);
  }, [on, restless, wild, power, delay]);
  return spot;
}

/** Decoded text that tears into see-through strips (lib/tear.ts). `wild` never comes to rest. */
export function Glitch({ text, className = "", wild = false, power, ...how }: { text: string; className?: string; wild?: boolean; power?: number; delay?: number; pace?: number; restless?: boolean }) {
  const shown = useScramble(text, how);
  const spot = useTear(text, { wild, power, restless: how.restless, delay: how.delay });
  return (
    <span className={`inline-block ${className}`}>
      <span className="sr-only">{text}</span>
      <span ref={spot} className="torn" aria-hidden>
        {shown}
      </span>
    </span>
  );
}

/** Breaks the sea behind large lettering. Takes the size of its parent, and a bit more. */
export function Cracks({ power = 0.8 }: { power?: number }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let timer = 0;
    const again = () => {
      crack(box.current, 120 + Math.random() ** 2 * 700, power * (0.6 + Math.random() * 0.4));
      timer = window.setTimeout(again, 300 + Math.random() ** 2 * 1900);
    };
    again();
    return () => clearTimeout(timer);
  }, [power]);
  return <span ref={box} className="pointer-events-none absolute -inset-x-[22%] -inset-y-[26%]" aria-hidden />;
}

/** The filters behind lib/tear.ts. One element shifts red, green and blue by different amounts along a map of strips. */
export function Tears() {
  return (
    <svg className="pointer-events-none absolute size-0" aria-hidden>
      {REACHES.flatMap((reach, r) =>
        Array.from({ length: PATTERNS }, (_, p) => (
          <filter key={`${r}-${p}`} id={`tear-${r}-${p}`} x="-0.3" y="-0.3" width="1.6" height="1.6" primitiveUnits="objectBoundingBox" colorInterpolationFilters="sRGB">
            <feFlood floodColor="rgb(128,128,255)" result="whole" />
            {Array.from({ length: STRIPS }, (_, i) => (
              <feFlood key={i} data-strip="" x="0" y="0" width="0.01" height="0.01" floodColor="rgb(128,128,255)" result={`s${i}`} />
            ))}
            <feMerge result="map">
              <feMergeNode in="whole" />
              {Array.from({ length: STRIPS }, (_, i) => (
                <feMergeNode key={i} in={`s${i}`} />
              ))}
            </feMerge>
            <feColorMatrix in="map" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 1 0 0" result="left" />
            {CHANNELS.map(({ name, far, off, matrix }) => (
              <Fragment key={name}>
                <feDisplacementMap in="SourceGraphic" in2="map" scale={reach * 2 * far} xChannelSelector="R" yChannelSelector="G" />
                <feOffset dx={reach * off} dy="0" />
                <feColorMatrix values={matrix} result={name} />
              </Fragment>
            ))}
            <feBlend in="red" in2="green" mode="screen" result="two" />
            <feBlend in="two" in2="blue" mode="screen" />
            <feComposite in2="left" operator="in" />
          </filter>
        )),
      )}
    </svg>
  );
}
const CHANNELS = [
  { name: "red", far: 1.16, off: -0.045, matrix: "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .82 0" },
  { name: "green", far: 1, off: 0, matrix: "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 .82 0" },
  { name: "blue", far: 0.84, off: 0.045, matrix: "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 .82 0" },
];
