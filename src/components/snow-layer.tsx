"use client";

import { useSyncExternalStore, type CSSProperties } from "react";
import { Snowflake } from "lucide-react";
import { useTranslations } from "next-intl";
import { readSnow, subscribeSnow, writeSnow } from "@/lib/snow-choice";

/** På mobil göms varannan (`.snow-flake:nth-child(even)` i globals.css). */
const COUNT = 30;

/** Spridda men fasta värden mellan 0 och 1, så att snön ser likadan ut vid varje ritning. */
const spread = (i: number, salt: number) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * Djupet styr allt: nära flingor är stora, snabba och tydliga, avlägsna små, långsamma
 * och bleka. De närmaste är kristaller, resten mjuka prickar.
 */
const FLAKES = Array.from({ length: COUNT }, (_, i) => {
  const depth = spread(i, 1);
  const crystal = depth > 0.62;
  const fall = 26 - depth * 13 + spread(i, 2) * 4;
  return {
    crystal,
    style: {
      // Jämnt fördelade i sidled med lite slump, annars klumpar de ihop sig.
      left: `${((i + spread(i, 3)) / COUNT) * 100}%`,
      "--size": `${(crystal ? 10 + (depth - 0.62) * 34 : 4 + depth * 8).toFixed(1)}px`,
      "--fade": (0.3 + depth * 0.35).toFixed(2),
      "--fall": `${fall.toFixed(1)}s`,
      // Negativ fördröjning: snön är redan på väg ned när den visas.
      "--start": `${(-spread(i, 4) * fall).toFixed(1)}s`,
      "--sway": `${(4 + spread(i, 5) * 4).toFixed(1)}s`,
      "--drift": `${(14 + spread(i, 6) * 30).toFixed(0)}px`,
      "--turn": `${(spread(i, 7) * 180 - 90).toFixed(0)}deg`,
    } as CSSProperties,
  };
});

/**
 * Snön är ren CSS och rör bara `transform`, så grafikkortet sköter den och ingen
 * JavaScript körs medan det snöar. Den ritas först i webbläsaren: då blinkar den inte
 * till för den som stängt av den.
 */
export function SnowLayer() {
  const t = useTranslations("snow");
  const on = useSyncExternalStore<boolean | null>(subscribeSnow, readSnow, () => null);
  if (on === null) return null;

  return (
    <div className="snow motion-reduce:hidden">
      {on && (
        <div aria-hidden className="snow-sky pointer-events-none fixed inset-0 z-20 overflow-hidden">
          {FLAKES.map((f, i) => (
            <span key={i} className="snow-flake" style={f.style}>
              <span className="snow-sway">
                {f.crystal ? <Snowflake className="size-full" strokeWidth={1.75} /> : <span className="snow-dot" />}
              </span>
            </span>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={() => writeSnow(!on)}
        aria-pressed={on}
        aria-label={t("label")}
        title={on ? t("off") : t("on")}
        className={`fixed bottom-4 right-4 z-20 grid size-10 place-items-center rounded-full border border-line bg-surface shadow-soft transition hover:border-accent-line hover:text-accent ${on ? "text-accent" : "text-faint"}`}
      >
        <Snowflake className="size-5" />
      </button>
    </div>
  );
}
