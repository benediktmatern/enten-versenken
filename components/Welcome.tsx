"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AKIMBO, BOSS, BURST, FOCUS, rattle, ROUND, SHELLS, start, unveil, useGame } from "@/lib/game";
import { HORIZON } from "@/lib/ocean/scene";
import { silence, sound } from "@/lib/sound";
import { Cracks, Glitch, useScramble, useTear } from "./Glitch";
import { SoundButton } from "./Hud";

const LADDER = [
  { hits: AKIMBO, name: "Akimbo" },
  { hits: BURST, name: "Dreierstoß" },
  { hits: FOCUS, name: "Hyperfokus" },
  { hits: FOCUS + BOSS, name: "Riesenente" },
];
const WORDS = [
  { text: "Enten", at: 1.0 },
  { text: "versenken", at: 1.55 },
];
const LANDED = 2.25; // Seconds until the last letter has hit the water
const at = (seconds: number) => ({ "--at": `${seconds}s` }) as React.CSSProperties;

/**
 * The opening. It waits behind a black curtain for whatever really has to load, then a cut goes across the
 * horizon, the boss comes up behind it (lib/game.ts) and the title slams onto the water. A click or a key skips ahead.
 */
export function Welcome({ muted, onMute }: { muted: boolean; onMute: () => void }) {
  const { loaded, open, best } = useGame();
  const [again] = useState(open); // Back from a round: everything is known already, so it goes quickly.
  const [skipped, setSkipped] = useState(false);
  const born = useRef(0);
  const still = useSyncExternalStore(silence.subscribe, silence.now, () => false);
  const ready = loaded.sea && loaded.sky && loaded.toys;

  useEffect(() => {
    born.current ||= performance.now();
    if (open) return;
    // Long enough to be read, and never stuck because something fails to load.
    const wait = ready ? 1100 : 9000;
    const timer = setTimeout(unveil, Math.max(born.current + wait - performance.now(), ready ? 250 : 0));
    return () => clearTimeout(timer);
  }, [ready, open]);

  useEffect(() => {
    if (!open || again || skipped) return;
    const timers = [setTimeout(rattle, LANDED * 1000), ...WORDS.map((word) => setTimeout(sound.slam, (word.at + 0.25) * 1000))];
    return () => timers.forEach(clearTimeout);
  }, [open, again, skipped]);

  useEffect(() => {
    if (!open) return;
    const skip = () => setSkipped(true);
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.("button")) return;
      if (e.code === "Enter" && !e.repeat) start();
      else skip();
    };
    addEventListener("keydown", key);
    addEventListener("pointerdown", skip);
    return () => {
      removeEventListener("keydown", key);
      removeEventListener("pointerdown", skip);
    };
  }, [open]);

  const haste = again || skipped ? 0.12 : 1;

  return (
    <div className={`welcome absolute inset-0 overflow-hidden ${open ? "open" : ""} ${again || skipped ? "swift" : ""}`} style={{ "--horizon": `${(1 - HORIZON) * 100}%` } as React.CSSProperties}>
      {!again && (
        <div className="pointer-events-none" role="status" aria-label={open ? undefined : "Lädt"}>
          <span className="curtain bottom-[calc(100%-var(--horizon))] h-[calc(var(--horizon)+12vw)] [--hinge:100%] [--way:-125%]" />
          <span className="curtain top-(--horizon) h-[calc(100%-var(--horizon)+12vw)] [--hinge:0%] [--way:125%]" />
          <span className="slit" />
          <div className="loader absolute inset-x-0 top-(--horizon) mx-auto grid w-[min(460px,72vw)] gap-4">
            <span className="flex gap-1.5">
              {[loaded.sea, loaded.sky, loaded.toys].map((done, i) => (
                <span key={i} className={`cell h-2.5 ${done ? "on" : ""}`} style={{ transitionDelay: `${i * 0.22}s` }} />
              ))}
            </span>
            <span className="grid grid-cols-3 text-center">
              <span className="label">Meer</span>
              <span className="label">Himmel</span>
              <span className="label">Enten</span>
            </span>
          </div>
        </div>
      )}

      {open && (
        <>
          <div className="absolute inset-x-0 top-0 flex items-start justify-between py-3 md:py-5">
            <div className={`plate from-left shove py-2 pr-5 pl-3 md:py-3 md:pr-9 md:pl-6 ${best ? "" : "invisible"}`} style={at(3.3)}>
              <p className="label">Rekord</p>
              <p className="readout text-[18px] leading-tight md:text-[34px]">
                <Glitch text={String(best)} delay={3.3 * haste} pace={90} />
              </p>
            </div>
            <div className="plate from-right shove flex cursor-auto items-center gap-2 py-1.5 pr-1.5 pl-3.5 md:py-2.5 md:pr-5 md:pl-7" style={at(3.3)}>
              {still && !muted && (
                <span className="alarm text-[10px] font-bold text-acid uppercase italic md:text-[13px]">
                  <span className="pointer-coarse:hidden">Klick für Sound</span>
                  <span className="hidden pointer-coarse:inline">Tipp für Sound</span>
                </span>
              )}
              <SoundButton muted={muted} onClick={onMute} />
            </div>
          </div>

          {/* The boss has the sky, the lettering the water. */}
          <div className="absolute inset-x-0 top-(--horizon) bottom-0 flex flex-col items-center justify-between gap-3 px-4 pt-[2svh] pb-3 text-center md:pb-4 [@media(max-height:460px)]:gap-1.5 [@media(max-height:460px)]:pb-2">
            <h1 className="title shout relative -mt-[6.5svh] text-[min(13.4vw,10.2svh,8.6rem)] leading-[0.96]!" aria-label="Enten versenken">
              <span className="fade absolute inset-0" style={at(LANDED)} aria-hidden>
                <Cracks />
              </span>
              {WORDS.map((word) => (
                <Word key={word.text} {...word} haste={haste} />
              ))}
            </h1>

            <div className="drop flex items-center gap-5 md:gap-7" style={at(3)}>
              <Marks />
              <button className="trigger launch press" onClick={start}>
                <Glitch text="Spiel starten" delay={3 * haste} restless />
              </button>
              <Marks turned />
            </div>

            <div className="grid w-[min(760px,100%)] gap-2 md:gap-3 [@media(max-height:620px)]:hidden">
              <h2 className="label fade" style={at(2.4)}>
                <Glitch text="Treffer ohne Fehlschuss" delay={2.4 * haste} />
              </h2>
              <ol className="grid grid-cols-4 gap-1.5 px-1.5 md:gap-3">
                {LADDER.map((step, i) => (
                  <li key={step.name} className="plate bare shove grid gap-1 pt-2 md:pt-3" style={{ ...at(2.45 + i * 0.09), ...(step.hits > FOCUS && { "--edge": "var(--blood)" }) } as React.CSSProperties}>
                    <span className="readout text-[22px] leading-none md:text-[34px]">{step.hits}</span>
                    <span className="pb-2.5 text-[9.5px] font-bold uppercase italic md:pb-4 md:text-[13px]">
                      <Glitch text={step.name} delay={(2.7 + i * 0.16) * haste} restless />
                    </span>
                    <span className="foot">
                      <span className="ignite h-1 md:h-1.5" style={at(2.8 + i * 0.16)} />
                    </span>
                  </li>
                ))}
              </ol>
            </div>

            <p className="fade text-[11px] font-medium text-balance italic md:text-[13px]" style={at(3.3)}>
              {ROUND} Sekunden, {SHELLS} Pfeile. <span className="pointer-coarse:hidden">Klick schießt, Leertaste lädt nach.</span>
              <span className="hidden pointer-coarse:inline">Tippen schießt, ein Tipp auf die Munition lädt nach.</span>
            </p>
          </div>
        </>
      )}
    </div>
  );
}

/** The letters slam down one by one, still scrambled, lock in, and never quite hold. */
function Word({ text, at: when, haste }: (typeof WORDS)[number] & { haste: number }) {
  const shown = useScramble(text, { delay: (when + 0.25) * haste, pace: 95 * haste, restless: true });
  const spot = useTear(text, { restless: true, delay: LANDED * haste, power: 0.8 });
  return (
    <span className="relative block whitespace-nowrap" aria-hidden>
      <span ref={spot} className="relative block">
        {[...shown].map((letter, i) => (
          <span key={i} className="slam relative" style={{ ...at(when + i * 0.065), "--lean": `${(i % 2 ? 1 : -1) * (14 + i * 4)}deg` } as React.CSSProperties}>
            {letter}
          </span>
        ))}
      </span>
    </span>
  );
}

function Marks({ turned = false }: { turned?: boolean }) {
  return (
    <span className="flex gap-1.5 max-md:hidden" aria-hidden>
      {[0, 1, 2].map((i) => (
        <span key={i} className="mark" style={{ "--i": turned ? 2 - i : i } as React.CSSProperties} />
      ))}
    </span>
  );
}
