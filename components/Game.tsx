"use client";

import { useEffect, useRef, useState } from "react";
import { AKIMBO, BURST, fire, type Mark, pause, quit, recall, reload, resume, start, useGame } from "@/lib/game";
import type { Ocean } from "@/lib/ocean/engine";
import { music } from "@/lib/music";
import { sound } from "@/lib/sound";
import { tear } from "@/lib/tear";
import { Cracks, Glitch, Tears } from "./Glitch";
import { Hud } from "./Hud";
import { Sea } from "./Sea";
import { Welcome } from "./Welcome";

const MUTE_KEY = "enten:mute";

export function Game() {
  const game = useGame();
  const ocean = useRef<Ocean | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [muted, setMuted] = useState(false);
  const { phase } = game;
  const darts = game.shells[0] + game.shells[1];

  useEffect(() => {
    recall();
    try {
      setMuted(localStorage.getItem(MUTE_KEY) === "1");
    } catch {}
  }, []);
  useEffect(() => sound.mute(muted), [muted]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (phase === "playing" && (e.code === "Space" || e.code === "KeyR")) {
        e.preventDefault();
        reload();
      } else if (e.code === "Escape" || e.code === "KeyP") {
        if (phase === "playing") pause();
        else resume();
      }
    };
    const away = () => document.hidden && pause();
    addEventListener("keydown", key);
    addEventListener("blur", pause);
    document.addEventListener("visibilitychange", away);
    return () => {
      removeEventListener("keydown", key);
      removeEventListener("blur", pause);
      document.removeEventListener("visibilitychange", away);
    };
  }, [phase]);

  // The soundtrack follows the game.
  const scene = phase === "title" || phase === "over" ? phase : game.boss === 0 ? "fallen" : game.boss ? "boss" : game.daze ? "dazed" : game.focus ? "hyper" : "play";
  const heat = game.boss ? game.rage : game.rung >= BURST ? 2 : game.rung >= AKIMBO ? 1 : 0;
  const hurry = phase === "playing" && game.seconds <= 10;
  useEffect(() => music.turn(scene, heat, hurry, phase === "paused"), [scene, heat, hurry, phase]);
  // It wants to play from the start, but most browsers insist on a click or a key first.
  useEffect(() => {
    sound.wake();
    const signs = ["pointerdown", "pointerup", "keydown"] as const;
    const wake = () => sound.wake();
    const hide = () => sound.sleep(document.hidden);
    signs.forEach((s) => addEventListener(s, wake));
    document.addEventListener("visibilitychange", hide);
    return () => {
      signs.forEach((s) => removeEventListener(s, wake));
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);
  // Buttons answer to the pointer.
  const hover = (e: React.PointerEvent) => {
    const to = (e.target as Element).closest("button");
    if (to && e.pointerType === "mouse" && !to.contains(e.relatedTarget as Node | null)) {
      sound.blip();
      tear(to, 240, 0.7);
    }
  };

  // The boss makes everything tremble when it comes and goes.
  useEffect(() => {
    if (!game.quake || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const frames = Array.from({ length: 22 }, (_, i) => {
      const far = 11 * (1 - i / 21) ** 1.4;
      return { transform: `translate(${(Math.random() - 0.5) * 2 * far}px, ${(Math.random() - 0.5) * 2 * far}px) scale(${1 + far / 500})` };
    });
    stage.current!.animate(frames, { duration: 1500 });
  }, [game.quake]);

  const shoot = (e: React.PointerEvent) => {
    if (phase !== "playing" || (e.target as Element).closest("button")) return;
    if (e.button === 2) return reload();
    if (e.button || !ocean.current) return;
    // A finger covers what it aims at, so it may miss by a little more.
    const went = fire(ocean.current, e.clientX / innerWidth, e.clientY / innerHeight, e.pointerType === "mouse" ? 0.004 : 0.018);
    if (went && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      stage.current!.animate([{ transform: "none" }, { transform: `scale(1.018) translate(${(Math.random() - 0.5) * 7}px, 7px) rotate(${(Math.random() - 0.5) * 0.5}deg)`, offset: 0.16 }, { transform: "none" }], { duration: 210, easing: "ease-out" });
  };
  const toggle = () => {
    try {
      localStorage.setItem(MUTE_KEY, muted ? "0" : "1");
    } catch {}
    setMuted(!muted);
  };

  return (
    <main
      onPointerDown={shoot}
      onPointerOver={hover}
      onContextMenu={(e) => phase === "playing" && e.preventDefault()}
      className={`fixed inset-0 touch-none overflow-hidden select-none ${phase === "title" ? "aim" : phase === "playing" ? (darts && !game.loading ? "aim" : "aim-empty") : ""} ${game.focus && phase === "playing" ? "hyper" : ""} ${game.daze && phase === "playing" ? "dazed" : ""}`}
    >
      <Tears />
      <div ref={stage} className="absolute inset-0">
        <Sea ocean={ocean} />
      </div>

      {game.wound > 0 && phase === "playing" && <span key={game.wound} className="wound" aria-hidden />}
      {phase === "playing" && <HitMark mark={game.mark} />}
      {(phase === "playing" || phase === "paused") && <Hud muted={muted} onMute={toggle} />}

      {phase === "title" && <Welcome muted={muted} onMute={toggle} />}

      {phase === "paused" && (
        <Panel title="Pause">
          <Help />
          <div className="flex gap-4 pl-1.5">
            <button autoFocus className="trigger press" onClick={resume}>
              Weiter
            </button>
            <button className="trigger quiet press" onClick={quit}>
              Beenden
            </button>
          </div>
        </Panel>
      )}
      {phase === "over" && <Result />}
    </main>
  );
}

/** Four slashes around the crosshair when a dart lands. They follow the pointer. */
function HitMark({ mark }: { mark: { id: number; kind: Mark } | null }) {
  const spot = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const follow = (e: PointerEvent) => void (spot.current!.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`);
    addEventListener("pointermove", follow, { passive: true });
    addEventListener("pointerdown", follow, { passive: true });
    return () => {
      removeEventListener("pointermove", follow);
      removeEventListener("pointerdown", follow);
    };
  }, []);
  return (
    <span ref={spot} className="pointer-events-none absolute top-0 left-0" aria-hidden>
      {mark && (
        <svg key={mark.id} className={`hitmark ${mark.kind}`} data-kind={mark.kind} viewBox="-40 -40 80 80" fill="none">
          <path d="M-14-14-31-31M14-14 31-31M-14 14-31 31M14 14 31 31" />
        </svg>
      )}
    </span>
  );
}

const TARGETS = [
  ["Gold", "100 Punkte, aber schnell"],
  ["Stahl", "hält drei Pfeile aus"],
  ["Kiste", "lädt sofort nach"],
  ["Rot-weiß", "verschonen, sonst ist die Serie weg"],
];

function Help() {
  return (
    <div className="grid gap-5 text-[14px] text-ink-2">
      <p>
        <span className="pointer-coarse:hidden">Linksklick schießt. Rechtsklick oder Leertaste lädt nach. Esc macht Pause.</span>
        <span className="hidden pointer-coarse:inline">Tippen schießt. Ein Tipp auf die Munition lädt nach.</span>
      </p>
      <dl className="grid gap-x-8 gap-y-1.5 md:grid-cols-2">
        {TARGETS.map(([name, note], i) => (
          <div key={name} className="flex gap-3">
            <dt className={`w-[9ch] shrink-0 font-bold uppercase italic ${i === 3 ? "hot" : "text-ink"}`}>{name}</dt>
            <dd>{note}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-10 grid cursor-auto items-center">
      <div role="dialog" aria-label={title} className="band px-6 py-12 md:py-16">
        <div className="mx-auto grid max-w-[860px] gap-6 md:gap-8">
          <h2 className="shout text-[clamp(1.7rem,5.6vw,4.6rem)] leading-none! relative justify-self-start">
            <Cracks />
            <Glitch text={title} restless />
          </h2>
          {children}
        </div>
      </div>
    </div>
  );
}

function Result() {
  const { score, shots, good, hits, longest, best, record } = useGame();
  // The last shots must not press the button.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 900);
    return () => clearTimeout(timer);
  }, []);
  const rows = [
    ["Treffer", hits],
    ["Quote", shots ? `${Math.round((good / shots) * 100)} %` : "–"],
    ["Beste Serie", longest],
    ["Rekord", best],
  ];
  return (
    <Panel title={record ? "Neuer Rekord" : "Zeit abgelaufen"}>
      <p className="flex items-baseline gap-3">
        <span className={`readout text-[64px] leading-none md:text-[104px] ${record ? "cool" : ""}`}>
          <Glitch text={String(score)} delay={0.3} pace={150} />
        </span>
        <span className="label text-[14px]! md:text-[18px]!">Punkte</span>
      </p>
      <dl className="grid grid-cols-2 gap-x-5 gap-y-3 pl-1.5 md:grid-cols-4">
        {rows.map(([label, value]) => (
          <div key={label} className="plate bare flex flex-col px-4 py-2.5 md:px-5">
            <dt className="label">{label}</dt>
            <dd className="readout text-[22px] leading-tight md:text-[28px]">
              <Glitch text={String(value)} delay={0.5} pace={90} />
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex gap-4 pl-1.5">
        <button disabled={!ready} className="trigger press" onClick={start}>
          Nochmal
        </button>
        <button disabled={!ready} className="trigger quiet press" onClick={quit}>
          Zum Start
        </button>
      </div>
    </Panel>
  );
}
