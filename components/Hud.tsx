import { Cracks, Glitch } from "./Glitch";
import { AKIMBO, BOSS, BURST, FOCUS, LIVES, pause, reload, SHELLS, useGame } from "@/lib/game";

const STEPS = [
  { at: AKIMBO, name: "Akimbo", tag: "Akimbo" },
  { at: BURST, name: "Dreierstoß", tag: "Stoß" },
  { at: FOCUS, name: "Hyperfokus", tag: "Fokus" },
] as const;

/** Everything on screen during a round. Slabs from the edges of the screen: acid for supplies, blood for danger. */
export function Hud({ muted, onMute }: { muted: boolean; onMute: () => void }) {
  const game = useGame();
  const late = game.seconds <= 10;
  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="absolute inset-x-0 top-0 grid grid-cols-[1fr_auto_1fr] items-start gap-3 py-3 md:py-5">
        <div className="plate from-left justify-self-start py-2 pr-5 pl-3 md:py-3 md:pr-9 md:pl-6">
          <p className="label">Punkte</p>
          <Digits value={game.score} length={5} className="score text-[18px] leading-tight md:text-[34px]" />
        </div>

        <div className="grid justify-items-center">
          <div className={`plate bare px-4 py-2 text-center md:px-8 md:py-3 ${late ? "alarm" : ""}`}>
            <p className="label">Zeit</p>
            <p className={`readout text-[18px] leading-tight md:text-[34px] ${late ? "hot" : ""}`} aria-label={`Noch ${game.seconds} Sekunden`}>
              {Math.floor(game.seconds / 60)}:{String(game.seconds % 60).padStart(2, "0")}
            </p>
          </div>
        </div>

        <div className="plate from-right pointer-events-auto flex cursor-auto justify-self-end py-1.5 pr-1.5 pl-3.5 md:py-2.5 md:pr-5 md:pl-7">
          <SoundButton muted={muted} onClick={onMute} />
          <button className="press grid size-9 place-items-center hover:text-acid" onClick={pause} aria-label="Pause">
            <svg viewBox="0 0 20 20" className="w-4.5" aria-hidden>
              <path d="M8.4 4 5.6 16M15.4 4l-2.8 12" stroke="currentColor" strokeWidth="3" />
            </svg>
          </button>
        </div>

        {game.boss !== null && <Health left={game.boss} />}
      </div>

      {game.banner && (
        <div key={game.banner.id} role="status" className={`banner ${game.banner.bad ? "[--edge:var(--blood)]" : ""} absolute inset-x-0 top-[23%] grid justify-items-center gap-3 px-4 text-center md:gap-4`}>
          <p className="shout relative text-[clamp(1.85rem,7vw,6.6rem)] leading-[0.95]!">
            <Cracks power={0.95} />
            <Glitch text={game.banner.title} wild pace={26} power={1.3} />
          </p>
          <p className="strip px-4 py-1.5 text-[11px] md:px-6 md:py-2 md:text-[16px]">
            <Glitch text={game.banner.note} delay={0.2} pace={14} />
          </p>
        </div>
      )}

      <div className="plate from-left absolute bottom-3 left-0 grid w-[calc(100%-44px)] max-w-[400px] gap-3 py-3 pr-12 pl-3 md:bottom-6 md:gap-4 md:py-5 md:pr-16 md:pl-6">
        <Ammo />
        <Series />
      </div>

      {game.hint && (
        <div key={game.hint.id} role="status" className={`hint plate from-right absolute right-0 bottom-[190px] py-2.5 pr-4 pl-6 md:bottom-6 md:py-4 md:pr-8 md:pl-10 ${game.hint.bad ? "[--edge:var(--blood)]" : ""}`}>
          <p className={`text-[15px] leading-tight font-extrabold uppercase italic md:text-[22px] ${game.hint.bad ? "hot" : "cool"}`}>
            <Glitch text={game.hint.title} pace={22} />
          </p>
          <p className="text-[11px] font-medium md:text-[13px]">{game.hint.note}</p>
        </div>
      )}

      {game.pops.map((p) => (
        <p key={p.id} className={`pop absolute ${p.bad ? "bad" : ""} text-[20px] md:text-[26px]`} style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }} aria-hidden>
          {p.points < 0 ? `−${-p.points}` : `+${p.points}`}
          {p.note && <span className="block text-[11px] font-bold uppercase md:text-[13px]">{p.note}</span>}
        </p>
      ))}
    </div>
  );
}

/** Like a counter on a machine: always the same number of places, the empty ones dark */
function Digits({ value, length, className = "" }: { value: number; length: number; className?: string }) {
  const digits = String(value);
  return (
    <p className={`readout ${className}`} aria-label={digits} data-value={value}>
      <span className="opacity-25" aria-hidden>
        {"0".repeat(Math.max(length - digits.length, 0))}
      </span>
      <Glitch text={digits} pace={45} />
    </p>
  );
}

/** The darts that are left. On touch screens the whole field reloads. A mouse has its own button for that and shoots right through. */
function Ammo() {
  const { shells, akimbo, loading } = useGame();
  const darts = shells[0] + shells[1];
  const low = !loading && darts <= 2;
  return (
    <button onClick={reload} aria-label={`Nachladen, noch ${darts} Pfeile`} className="press pointer-coarse:pointer-events-auto grid grid-cols-[auto_1fr] items-end gap-x-4 text-left">
      <span className="grid gap-1.5">
        <span className="label">Munition</span>
        <span className={`readout text-[34px] leading-none md:text-[46px] ${low ? "hot alarm" : "cool"}`}>
          {loading ? "––" : String(darts).padStart(2, "0")}
          <span className="text-[13px] opacity-55 md:text-[15px]">/{SHELLS * (akimbo ? 2 : 1)}</span>
        </span>
      </span>
      <span className="grid justify-items-end gap-1.5">
        {!darts && !loading ? (
          <span className="alarm hot text-[12px] font-bold uppercase">Nachladen</span>
        ) : (
          // As in the hands: the left blaster first
          (akimbo ? [1, 0] : [0]).map((side) => (
            <span key={side} className={`flex items-center gap-1 ${loading ? "loading" : ""}`} aria-hidden>
              {akimbo && <span className="mr-1 text-[10px] text-ink-2">{side ? "L" : "R"}</span>}
              {Array.from({ length: SHELLS }, (_, i) => (
                <span key={i} className={`shell ${akimbo ? "h-4!" : ""} ${i < shells[side] ? "" : "spent"}`} style={{ "--i": i } as React.CSSProperties} />
              ))}
            </span>
          ))
        )}
      </span>
    </button>
  );
}

/** The ladder to hyperfocus. In it, the time that is left and the way to the boss. */
function Series() {
  const { rung, times, focus, prey, boss, daze, lives } = useGame();
  const next = STEPS.find((s) => rung < s.at);
  const fighting = boss !== null && focus > 0;
  const status = fighting ? "Versenk die Riesenente" : focus ? `Boss ${prey}/${BOSS}` : daze ? `Benebelt, ${daze} s` : next ? `Noch ${next.at - rung} bis ${next.name}` : "";
  return (
    <div className="grid gap-2.5 border-t-2 border-line pt-3 md:pt-4" aria-label={`${rung} Treffer in Folge`} data-times={times}>
      <div className="flex items-end justify-between gap-3">
        <span className="grid gap-1.5">
          <span className="label"><Glitch text={focus ? "Hyperfokus" : "Serie"} /></span>
          <span className={`text-[12px] leading-none font-bold italic uppercase md:text-[13px] ${focus || daze ? "hot" : ""}`}>
            <Glitch text={status} pace={12} restless={focus > 0} />
          </span>
        </span>
        <span key={times} className={`readout bump text-[24px] leading-none md:text-[30px] ${times > 1 ? "hot" : "opacity-40"}`}>×{times}</span>
      </div>
      {fighting ? (
        // Throws of the boss that the player can still take
        <span className="flex items-center gap-1.5" role="img" aria-label={`Noch ${lives} Leben`}>
          <span className="label mr-2">Leben</span>
          {Array.from({ length: LIVES }, (_, i) => (
            <span key={i} className={`cell h-4 [--edge:var(--acid)] ${i < lives ? "on" : ""}`} />
          ))}
        </span>
      ) : focus > 0 ? (
        <>
          <span className="gauge h-2.5">
            <span className="lit" style={{ transform: `scaleX(${focus})` }} />
          </span>
          <span className="flex h-3 items-center gap-1 max-md:hidden" aria-hidden>
            {Array.from({ length: BOSS }, (_, i) => (
              <span key={i} className={`cell h-1.5 ${i < prey ? "on" : ""}`} />
            ))}
          </span>
        </>
      ) : (
        <>
          <span className="flex gap-1" aria-hidden>
            {Array.from({ length: FOCUS }, (_, i) => (
              <span key={i} className={`cell h-2.5 ${i < rung ? "on" : ""}`} />
            ))}
          </span>
          <span className="grid grid-cols-7 text-[10px] leading-3 font-semibold italic uppercase max-md:hidden" aria-hidden>
            {STEPS.map((s, i) => (
              <span key={s.at} className={`text-right transition-colors ${rung >= s.at ? "hot" : "text-ink-2"}`} style={{ gridColumn: `${(STEPS[i - 1]?.at ?? 0) + 1} / ${s.at + 1}` }}>
                {s.tag}
              </span>
            ))}
          </span>
        </>
      )}
    </div>
  );
}

function Health({ left }: { left: number }) {
  return (
    <div className="plate bare [--edge:var(--blood)] col-span-3 grid w-[min(860px,calc(100%-48px))] grid-cols-[1fr_auto] items-center gap-x-5 gap-y-1.5 justify-self-center px-5 py-2 md:-mt-1 md:grid-cols-[auto_1fr_auto] md:px-7" role="meter" aria-label="Riesenente" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(left * 100)}>
      <span className="readout text-[14px] uppercase md:text-[17px]">
        <Glitch text="Riesenente" wild={left < 0.35} restless />
      </span>
      <span className="readout hot text-right text-[14px] md:order-3 md:w-[4ch] md:text-[17px]">{Math.ceil(left * 100)}%</span>
      <span className="gauge h-3 max-md:col-span-2 md:h-3.5">
        <span className="ghost" style={{ transform: `scaleX(${left})` }} />
        <span className="lit" style={{ transform: `scaleX(${left})` }} />
      </span>
    </div>
  );
}

export function SoundButton({ muted, onClick }: { muted: boolean; onClick: () => void }) {
  return (
    <button className="press grid size-9 place-items-center hover:text-acid" onClick={onClick} aria-label={muted ? "Ton einschalten" : "Ton ausschalten"}>
      <svg viewBox="0 0 20 20" className="w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <path d="M3 8v4h3l4 3.5v-11L6 8z" fill="currentColor" />
        <path d={muted ? "m13.5 8 4 4m0-4-4 4" : "m13 7 2 3-2 3M15.5 4l3.5 6-3.5 6"} />
      </svg>
    </button>
  );
}
