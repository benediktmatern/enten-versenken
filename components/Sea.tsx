"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { appear, arrive, boss, drum, flow, pace, phase, rush, strike, struck, tick, tipsy } from "@/lib/game";
import { createOcean, type Ocean } from "@/lib/ocean/engine";
import { sky } from "@/lib/sky/modes";
import { sound } from "@/lib/sound";
import { jolt, zones } from "@/lib/tear";

const PIXELS = 2.1e6; // Beyond that, sharpness costs more speed than it is worth

/** The sea under the sky of the current mode. Also the clock of the game. */
export function Sea({ ocean: handle }: { ocean: RefObject<Ocean | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [contexts, setContexts] = useState(0);

  useEffect(() => {
    const el = canvas.current!;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ocean = createOcean(el, {
      ready: (what) => {
        if (what) arrive(what);
        still();
      },
      splash: (power, distance) => phase() === "playing" && sound.splash(power, distance),
      thunder: () => phase() === "playing" && sound.thunder(),
      strike,
      struck,
    });
    arrive("sea");
    if (reduce) appear();
    if (!ocean) {
      arrive("sky");
      arrive("toys");
      return; // The plain tone behind the canvas stays visible.
    }
    handle.current = ocean;

    let quality = 1;
    let time = 40;
    let shown = 0; // Seconds since the picture opened
    let before = 0;
    let slow = 0;
    let frame = 0;
    let seen = phase();

    let shock = 0;
    const draw = (dt: number, real = 0) => {
      // When the picture breaks badly, the interface goes with it.
      const mad = rush()[1];
      if (mad > shock + 0.3 && mad > 0.75) jolt(mad);
      shock = mad;
      time += dt;
      ocean.draw({ time, dt, real, ...drum(), boss: boss(), haze: tipsy(), flow: flow(), zones: zones(), steady: reduce, rush: reduce ? [rush()[0], 0, 0] : rush(), ...sky(real), reveal: reduce ? 1 : 1 - (1 - Math.min(shown / 2, 1)) ** 3, aiming: phase() === "playing" });
    };
    /** With reduced motion the sea only moves during a round. */
    const resting = () => phase() === "paused" || (reduce && phase() !== "playing");
    const still = () => void (reduce && resting() && draw(0));
    const fit = () => Math.min(devicePixelRatio, 1.5, Math.sqrt(PIXELS / (el.clientWidth * el.clientHeight || 1)));
    const resize = () => {
      ocean.resize(fit() * quality);
      draw(0);
    };
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      const real = before ? Math.min((now - before) / 1000, 0.25) : 0;
      before = now;
      if (resting()) {
        if (seen !== phase()) still(); // Back on the start screen, or paused: one last picture
        seen = phase();
        return;
      }
      seen = phase();
      // Trade sharpness for smoothness on slower devices. Before drawing, because a resize empties the canvas.
      if (shown > 3 && real) slow = Math.max(0, slow + (real > 0.022 ? 1 : -0.4));
      if (slow > 30 && quality > 0.5) {
        quality *= 0.8;
        slow = 0;
        ocean.resize(fit() * quality);
      }
      if (real) tick(ocean, real);
      draw(Math.min(real, 0.05) * pace(), real);
      shown += real;
    };
    const move = (e: PointerEvent) => ocean.point(e.clientX / innerWidth, e.clientY / innerHeight);
    const leave = () => ocean.leave();
    const lost = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(frame);
    };
    const restored = () => setContexts((n) => n + 1);

    resize();
    const sized = new ResizeObserver(resize);
    sized.observe(el);
    el.addEventListener("webglcontextlost", lost);
    el.addEventListener("webglcontextrestored", restored);
    addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      handle.current = null;
      sized.disconnect();
      removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
      el.removeEventListener("webglcontextlost", lost);
      el.removeEventListener("webglcontextrestored", restored);
    };
  }, [contexts, handle]);

  return <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full bg-[#1a242b]" />;
}
