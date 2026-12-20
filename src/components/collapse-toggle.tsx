"use client";

import { ChevronDown } from "lucide-react";

/**
 * Fäll in och ut. Används av både filterpanelen och kartan så att de två fälten
 * har samma affordans: en pil mitt i rubrikraden, nedåt när något är dolt och
 * uppåt när det är utfällt.
 *
 * Pilen roteras i stället för att bytas ut, vilket ger en mjukare övergång och
 * håller knappens bredd konstant.
 *
 * Den ser ut som en knapp: kant, accentfärg och en kraftig pil. Förut var den en
 * grå chevron utan kant, och testarna hittade den inte – filtret och kartan såg
 * ut att sakna ett sätt att fällas ihop.
 *
 * På mobil är den mindre och ligger längst till höger i raden (se `ROW_GRID`).
 * I mitten, i full storlek, tog den så mycket plats att knapparna bredvid fick
 * krympa till ikoner – "Rensa" blev ett ensamt kryss som ingen förstod.
 * Tryckytan är ändå minst 44 px (globals.css), och hela raden fäller.
 */
/**
 * Rubrikradens rutnät, gemensamt för kartan och filtret så att pilarna hamnar
 * rakt under varandra. På mobil: titel till vänster, knappar och pil till höger
 * (pilen får `order-last`). Från sm: tre spalter med pilen mitt i fältet oavsett
 * hur breda sidorna är.
 */
export const ROW_GRID =
  "grid grid-cols-[minmax(0,1fr)_auto_auto] gap-1.5 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:gap-3";

/** Klass för pilen i `ROW_GRID`: sist på mobil, i mitten från sm. */
export const ROW_TOGGLE = "order-last sm:order-none";

export function CollapseToggle({
  expanded,
  onToggle,
  label,
  compact,
  className = "",
}: {
  expanded: boolean;
  onToggle: () => void;
  /** Beskriver vad klicket gör, för skärmläsare och verktygstips */
  label: string;
  compact?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        // Hela rubrikraden är klickbar; annars skulle klicket räknas två gånger.
        e.stopPropagation();
        onToggle();
      }}
      aria-expanded={expanded}
      aria-label={label}
      title={label}
      // Hover och tryckyta ligger i globals.css: Tailwinds hover-variant gäller
      // även på pekskärm, där tillståndet annars blir kvar efter ett tryck.
      className={`collapse-toggle inline-flex items-center justify-center rounded-full border border-accent-line bg-accent-soft text-accent shadow-soft transition ${
        compact ? "h-6 w-9 sm:h-7 sm:w-12" : "h-7 w-9 sm:h-8 sm:w-14"
      } ${className}`}
    >
      <ChevronDown
        strokeWidth={2.75}
        className={`transition-transform duration-200 ease-out motion-reduce:transition-none ${compact ? "size-3.5 sm:size-4" : "size-4 sm:size-5"} ${
          expanded ? "rotate-180" : ""
        }`}
      />
    </button>
  );
}
