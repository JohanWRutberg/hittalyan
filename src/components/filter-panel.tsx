"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { SlidersHorizontal, X, BellPlus, Search, ChevronUp, ChevronDown, Bookmark, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import type { AreaMap, Filters } from "@/lib/filters";
import type { AreaCounts } from "@/lib/areas";
import { filtersToQuery, parseFilters } from "@/lib/filters";
import { FilterFields, Check } from "@/components/filter-fields";
import type { Market } from "@/lib/markets";
import { useRevealResults, useStickyPanel, useSuspendSticky } from "@/components/sticky-panel";
import { CollapseToggle, ROW_GRID, ROW_TOGGLE } from "@/components/collapse-toggle";
import { BuildingLoader } from "@/components/building-loader";
import { useListingsNav } from "@/components/listings-nav";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { SearchPresets } from "@/components/search-presets";
import type { SearchPresetDTO } from "@/lib/search-preset-actions";

/** Ett filter utan några val, att visa medan "Rensa" laddar. */
const NO_FILTERS = parseFilters({});

export function FilterPanel({
  areas,
  filters,
  activeCount,
  counts,
  market,
  presets = [],
}: {
  areas: AreaMap;
  filters: Filters;
  activeCount: number;
  counts?: AreaCounts;
  market: Market;
  /** Användarens sparade sökningar i den här kön. */
  presets?: SearchPresetDTO[];
}) {
  const t = useTranslations("filters");
  const { navigate, pending } = useListingsNav();
  // Uppe i toppen är filtret en del av den fastnaglade panelen: kompaktare, och
  // raka hörn där kartan och sorteringen tar vid.
  const pinned = useStickyPanel();
  const revealResults = useRevealResults();
  const suspendSticky = useSuspendSticky();
  // Ihopfällt från början, även med aktiva filter. Förut var det utfällt på
  // desktop när filter var aktiva, men sedan sökningen sparas mellan besöken är
  // filter nästan alltid aktiva – och ett utfällt formulär trycker ned både kartan
  // och träffarna mer än en skärmhöjd. Valen syns i siffran bredvid rubriken.
  const [open, setOpenState] = useState(false);
  // De sparade sökningarna fälls ut för sig, under rubrikraden.
  const [presetsOpen, setPresetsOpen] = useState(false);
  // Formuläret har listan överst, så remsan behövs inte när det är utfällt. Den
  // stängs då på riktigt, i stället för att bara döljas: annars dök den upp igen
  // när formuläret fälldes ihop, och knappen bytte utseende fram och tillbaka
  // utan att man rört den.
  const setOpen = (next: boolean) => {
    setOpenState(next);
    if (next) setPresetsOpen(false);
    else setFormPresetsOpen(false);
  };
  // I det utfällda formuläret är de sparade sökningarna ihopfällda bakom en rad.
  // De låg förut alltid överst och tryckte ned sökfälten, så att det var svårt
  // att se var man söker. Fälls ihop igen varje gång formuläret stängs.
  const [formPresetsOpen, setFormPresetsOpen] = useState(false);
  // Med formuläret utfällt visar knappen var listan ligger i stället för att
  // fälla ut remsan: dit scrollas, och listan blinkar till.
  const formPresetsRef = useRef<HTMLDivElement>(null);
  const [flashPresets, setFlashPresets] = useState(false);
  useEffect(() => {
    if (!flashPresets) return;
    const id = setTimeout(() => setFlashPresets(false), 900);
    return () => clearTimeout(id);
  }, [flashPresets]);
  function onPresetsButton() {
    if (!open) {
      setPresetsOpen(!presetsOpen);
      return;
    }
    // Med formuläret utfällt fälls listan ut där, överst i formuläret.
    setFormPresetsOpen(true);
    formPresetsRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    setFlashPresets(true);
  }
  // Listan visas både i remsan under rubrikraden och överst i formuläret.
  const [presetItems, setPresetItems] = useState(presets);
  const closeAfterPreset = () => {
    setPresetsOpen(false);
    setFormPresetsOpen(false);
    // Formuläret fälls ihop: dess fält läser filtren bara när det monteras, och
    // hade annars visat den gamla sökningen.
    setOpen(false);
  };
  // Utfällt fastnar panelen inte, så att hela formuläret går att scrolla igenom.
  useEffect(() => {
    suspendSticky(open || presetsOpen);
    return () => suspendSticky(false);
  }, [open, presetsOpen, suspendSticky]);
  const query = filtersToQuery(filters);
  // Sorteringen ligger inte i filtren, men rensas också.
  const sorted = !!useSearchParams().get("sort");

  // "Rensa" nollställer allt: filter, lägen och sortering. Efter en bekräftelse,
  // eftersom ett felklick annars tar bort en sökning man byggt upp.
  const [confirmClear, setConfirmClear] = useState(false);
  // Medan den tomma sökningen laddar visar formuläret redan tomma fält, så att
  // det syns att rensningen gått fram. Släpps när svaret är framme, och då är
  // filtren från servern också tomma.
  const [clearing, setClearing] = useState(false);
  if (clearing && !pending) setClearing(false);
  const formFilters = clearing ? NO_FILTERS : filters;
  function clearAll() {
    setClearing(true);
    navigate("/lagenheter");
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = parseFilters(new FormData(e.currentTarget));
    const q = new URLSearchParams(filtersToQuery(f));
    const cur = new URLSearchParams(window.location.search);
    if (cur.get("sort")) q.set("sort", cur.get("sort")!);
    navigate(`/lagenheter?${q}`);
    setAwaitingResults(true);
  }

  // Panelen fälls ihop när de nya träffarna är framme, inte direkt vid klicket:
  // då hinner Sök-knappen visa att det laddar, och det man ser när formuläret
  // försvinner är de nya träffarna – inte de gamla, nedtonade. Ihopfälld har
  // panelen gjort sitt; utfälld tog den ofta hela skärmen på en telefon. Valen
  // syns fortfarande i siffran bredvid rubriken.
  //
  // Räknas fram under renderingen i stället för i en effekt, så att panelen fälls
  // ihop i samma rendering som träffarna byts – inte en bildruta efter.
  const [awaitingResults, setAwaitingResults] = useState(false);
  const [revealTick, setRevealTick] = useState(0);
  if (awaitingResults && !pending) {
    setAwaitingResults(false);
    setOpen(false);
    setRevealTick((n) => n + 1);
  }
  // Man har ofta scrollat ned genom formuläret till Sök-knappen. När det fälls
  // ihop hade listans början då legat ovanför skärmen; tillbaka upp, så att de
  // nya träffarna syns direkt under filtret. En gång per sökning, därför räknaren.
  const revealedTick = useRef(0);
  useEffect(() => {
    if (revealTick === revealedTick.current) return;
    revealedTick.current = revealTick;
    revealResults();
  }, [revealTick, revealResults]);

  return (
    <div
      // overflow-clip, inte hidden: hidden gör panelen till en scrollbehållare, och då
      // fastnar Sök-raden längst ned mot panelen i stället för mot skärmen.
      className="card overflow-clip transition-[border-radius] duration-200 ease-out motion-reduce:transition-none"
      // Fastnaglat sitter filtret direkt under kartan: raka hörn, och ingen egen
      // överkant, eftersom kartans underkant redan drar linjen.
      style={pinned ? { borderRadius: 0, borderTopWidth: 0 } : undefined}
    >
      {/* Pilen i mitten från sm, längst till höger på mobil (ROW_GRID). Hela raden
          fäller in och ut – en generös tryckyta på mobil. Pilen inuti är den
          tangentbordsnåbara kontrollen; raden är en ren pekargenväg. */}
      <div
        onClick={() => setOpen(!open)}
        className={`${ROW_GRID} cursor-pointer items-center transition-[padding] duration-200 ease-out motion-reduce:transition-none ${
          pinned ? "px-3 py-1.5" : "px-4 py-3 sm:px-5"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2 justify-self-start text-sm font-semibold">
          <SlidersHorizontal className="size-4 shrink-0 text-accent" />
          <span className="truncate">{t("title")}</span>
          {activeCount > 0 && <span className="shrink-0 rounded-full bg-brand-600 px-2 py-0.5 text-xs text-white">{activeCount}</span>}
        </div>
        <CollapseToggle expanded={open} onToggle={() => setOpen(!open)} label={open ? t("hide") : t("show")} compact={pinned} className={ROW_TOGGLE} />
        <div className="flex items-center gap-1.5 justify-self-end sm:gap-2">
          {/* Bara från sm och uppåt. På en telefon får rubrikraden inte plats med en
              knapp till utan att "Bevaka" krymper till en ikon; där ligger de sparade
              sökningarna i stället överst i det utfällda filtret. De långa texterna
              ("Sparade sökningar", "Bevaka detta filter") får plats först från lg –
              smalare än så gick knapparna in över pilen i mitten. Texten är hela
              ordet, inte "Sparade": bredvid "Filter" lästes det som ett filter. */}
          <button
            type="button"
            aria-expanded={open ? undefined : presetsOpen}
            aria-label={t("presets.title")}
            title={t("presets.title")}
            onClick={(e) => {
              e.stopPropagation();
              onPresetsButton();
            }}
            className={`btn-ghost hidden px-2.5 py-1.5 text-xs sm:inline-flex ${presetsOpen ? "text-accent" : ""}`}
          >
            <Bookmark className={`size-3.5 ${presetsOpen ? "fill-current" : ""}`} />
            <span className="hidden lg:inline">{t("presets.title")}</span>
            {presetItems.length > 0 && <span className="text-muted">{presetItems.length}</span>}
          </button>
          {(activeCount > 0 || sorted) && (
            <button
              type="button"
              title={t("clearAll.title")}
              onClick={(e) => {
                e.stopPropagation();
                setConfirmClear(true);
              }}
              className="btn-ghost px-2 py-1.5 text-xs sm:px-2.5"
            >
              {/* Ordet syns även på mobil. Ett ensamt kryss bredvid pilen lästes inte
                  som "rensa" – det kunde lika gärna ha stängt panelen. */}
              <X className="hidden size-3.5 sm:block" /> {t("clear")}
            </button>
          )}
          <Link href={`/bevakningar/ny?${query}`} onClick={(e) => e.stopPropagation()} className="btn-secondary px-2.5 py-1.5 text-xs sm:px-3">
            <BellPlus className="size-3.5" /> <span className="lg:hidden">{t("watchThisShort")}</span><span className="hidden lg:inline">{t("watchThis")}</span>
          </Link>
        </div>
      </div>
      {/* Stabil behållare runt formuläret, som den fastnaglade panelen mäter för
          att släppa platsen när formuläret krymper (se listings-map.tsx). */}
      <div data-sticky-collapsible>
      {/* Med formuläret utfällt ligger listan redan överst i det. */}
      {presetsOpen && !open && (
        <SearchPresets
          market={market}
          items={presetItems}
          setItems={setPresetItems}
          onApplied={closeAfterPreset}
          className="border-t border-line p-4 sm:px-5"
        />
      )}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="form"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-clip border-t border-line"
          >
            {/* Utanför filterformuläret: spara-fältet är ett eget formulär, och
                formulär får inte ligga i varandra. */}
            <div
              ref={formPresetsRef}
              className={`scroll-mt-24 border-b border-line transition-colors duration-500 ${flashPresets ? "bg-accent-soft" : ""}`}
            >
              <button
                type="button"
                aria-expanded={formPresetsOpen}
                aria-controls="form-presets"
                onClick={() => setFormPresetsOpen(!formPresetsOpen)}
                className="flex w-full items-center gap-2 px-5 py-3 text-left text-sm font-semibold hover:text-accent"
              >
                <Bookmark className={`size-4 shrink-0 text-accent ${formPresetsOpen ? "fill-current" : ""}`} />
                <span>{t("presets.title")}</span>
                {presetItems.length > 0 && <span className="font-normal text-muted">{presetItems.length}</span>}
                <ChevronDown
                  className={`ml-auto size-4 text-muted transition-transform duration-200 motion-reduce:transition-none ${formPresetsOpen ? "rotate-180" : ""}`}
                />
              </button>
              {formPresetsOpen && (
                <div id="form-presets" className="px-5 pb-4">
                  <SearchPresets
                    market={market}
                    items={presetItems}
                    setItems={setPresetItems}
                    onApplied={closeAfterPreset}
                    showTitle={false}
                  />
                </div>
              )}
            </div>
            {/* Formuläret byggs om när filtren ändras – efter "Rensa", en sparad
                sökning eller en sökning. Fälten läser filtren bara när de
                monteras, och visade annars kvar de gamla valen trots att listan
                redan var rensad. */}
            <form key={filtersToQuery(formFilters)} onSubmit={onSubmit}>
            {/* Hela formuläret, utan egen scrollbar: utfällt fastnar panelen inte. */}
            <div className="space-y-5 p-5">
              <FilterFields
                areas={areas}
                initial={formFilters}
                counts={counts}
                market={market}
                extra={<Check name="nya" label={t("onlyNew")} checked={formFilters.nya} />}
              />
              {/* "Dölj" även längst ned: panelen kan vara lång, och den enda knappen
                  satt förut högst upp, där testarna inte hittade den.
                  Raden står kvar i skärmens underkant medan formuläret scrollar
                  förbi, så att Sök alltid går att nå utan att scrolla ned. Det
                  kräver overflow-clip (inte hidden) på panelen och den utfällbara
                  rutan ovanför. Utfällt fastnar panelen inte, så sidan scrollar. */}
              <div className="sticky bottom-0 z-10 -mx-5 -mb-5 flex justify-end gap-2 border-t border-line bg-surface px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-10px_20px_-14px_rgb(15_23_42/0.3)]">
                <button type="button" onClick={() => setOpen(false)} className="btn-ghost">
                  <ChevronUp className="size-4" /> {t("hide")}
                </button>
                <button type="submit" disabled={pending} className="btn-primary">
                  {pending ? <BuildingLoader className="size-4" strokeWidth={2.2} /> : <Search className="size-4" />}{" "}
                  {pending ? t("submitting") : t("submit")}
                </button>
              </div>
            </div>
            </form>
          </motion.div>
        )}
      </AnimatePresence>
      </div>
      <ConfirmDialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={clearAll}
        tone="neutral"
        icon={RotateCcw}
        title={t("clearAll.title")}
        description={t("clearAll.text")}
        confirmLabel={t("clearAll.confirm")}
      />
    </div>
  );
}
