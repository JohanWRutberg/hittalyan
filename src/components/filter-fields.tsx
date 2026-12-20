"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Home, ListFilter, MapPin, X, type LucideIcon } from "lucide-react";
import type { AreaMap, Filters } from "@/lib/filters";
import type { AreaCounts } from "@/lib/areas";
import { marketInfo, type Market } from "@/lib/markets";

/**
 * Gemensamma filterfält för lägenhetslistan och bevakningsformuläret.
 * Renderas inuti ett <form>; fältens namn matchar filterSchema.
 */
export function FilterFields({
  areas,
  initial,
  compact,
  counts,
  market,
  extra,
}: {
  areas: AreaMap;
  initial: Partial<Filters>;
  compact?: boolean;
  /** Antal annonser per område med övriga filter applicerade. Utan counts visas inga siffror. */
  counts?: AreaCounts;
  /** Förmedlingen filtren gäller; alla har inte samma uppgifter om annonserna. */
  market: Market;
  /** Fler fält i avsnittet om annonserna, t.ex. "Visa bara nya" i listans filter. */
  extra?: ReactNode;
}) {
  const t = useTranslations("filters");
  const info = marketInfo(market);
  const [kommuner, setKommuner] = useState<string[]>(initial.kommuner ?? []);
  const [stadsdelar, setStadsdelar] = useState<string[]>(initial.stadsdelar ?? []);
  // Används valen som "bara de här" eller "allt utom de här"?
  const [excludeKommuner, setExcludeKommuner] = useState(!!initial.uteslutKommuner);
  const [excludeStadsdelar, setExcludeStadsdelar] = useState(!!initial.uteslutStadsdelar);

  /** Kommunerna som sökningen faktiskt omfattar, med tanke på läget. */
  const kommunerInScope = (ks: string[], exclude: boolean) =>
    !ks.length ? Object.keys(areas) : exclude ? Object.keys(areas).filter((k) => !ks.includes(k)) : ks;
  /** Stadsdelar utanför kommunerna i sökningen går inte att välja, och tas bort. */
  const pruneStadsdelar = (ks: string[], exclude: boolean) => {
    if (!ks.length) return;
    const scope = kommunerInScope(ks, exclude);
    setStadsdelar((cur) => cur.filter((s) => scope.some((k) => areas[k]?.includes(s))));
  };

  // Stadsdelar: alla i de kommuner sökningen omfattar. Utan avgränsning bara de som
  // har annonser (hela registret är ~1 000 namn), eller alla om vi saknar antal.
  const narrowed = kommuner.length > 0 && !excludeKommuner;
  const stadsdelOptions = useMemo(() => {
    const src = kommunerInScope(kommuner, excludeKommuner);
    const opts: { name: string; count: number }[] = [];
    const seen = new Set<string>();
    for (const k of src) {
      for (const s of areas[k] ?? []) {
        const count = counts?.stadsdel[`${k}|${s}`] ?? 0;
        if (!narrowed && counts && count === 0) continue;
        if (seen.has(s)) {
          const existing = opts.find((o) => o.name === s);
          if (existing) existing.count += count;
          continue;
        }
        seen.add(s);
        opts.push({ name: s, count });
      }
    }
    return opts.sort((a, b) => a.name.localeCompare(b.name, "sv"));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- kommunerInScope beror bara på areas
  }, [areas, kommuner, excludeKommuner, narrowed, counts]);

  const kommunOptions = useMemo(
    () => Object.keys(areas).map((k) => ({ name: k, count: counts?.kommun[k] ?? 0 })),
    [areas, counts],
  );

  function toggle(list: string[], v: string) {
    return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
  }

  // Fälten är grupperade i avsnitt med egen ram – var, vad för bostad och vilka
  // annonser – så att det syns vad som hör ihop. Utan grupperna flöt ett tiotal
  // fält ihop till en enda vit yta.
  //
  // Från lg två spalter: platsen till vänster, bostaden och annonserna till höger.
  // Formuläret blir då ungefär hälften så högt och Sök-knappen hamnar närmare.
  // Inte i bevakningsformuläret (compact), som redan är smalt.
  return (
    <div className={compact ? "space-y-4" : "space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4 lg:space-y-0"}>
      <input type="hidden" name="kommuner" value={kommuner.join(",")} />
      <input type="hidden" name="stadsdelar" value={stadsdelar.join(",")} />
      <input type="hidden" name="uteslutKommuner" value={excludeKommuner ? "1" : ""} />
      <input type="hidden" name="uteslutStadsdelar" value={excludeStadsdelar ? "1" : ""} />

      <FilterSection icon={MapPin} title={t("sections.where")}>
        <fieldset>
          <legend className="sr-only">{t("kommun")}</legend>
          <PickerHeading
            label={t("kommun")}
            exclude={excludeKommuner}
            onChange={(v) => {
              setExcludeKommuner(v);
              pruneStadsdelar(kommuner, v);
            }}
            selected={kommuner.length}
            onClear={() => {
              setKommuner([]);
              setExcludeKommuner(false);
            }}
          />
          <ChipPicker
            options={kommunOptions}
            showCounts={!!counts}
            selected={kommuner}
            exclude={excludeKommuner}
            onToggle={(v) => {
              const next = toggle(kommuner, v);
              setKommuner(next);
              pruneStadsdelar(next, excludeKommuner);
            }}
            placeholder={excludeKommuner ? t("excludeKommunerNone") : t("allKommuner")}
          />
        </fieldset>

        <fieldset>
          <legend className="sr-only">{t("area")}</legend>
          <PickerHeading
            label={t("area")}
            exclude={excludeStadsdelar}
            onChange={setExcludeStadsdelar}
            selected={stadsdelar.length}
            onClear={() => {
              setStadsdelar([]);
              setExcludeStadsdelar(false);
            }}
          />
          <ChipPicker
            options={stadsdelOptions}
            showCounts={!!counts}
            selected={stadsdelar}
            exclude={excludeStadsdelar}
            onToggle={(v) => setStadsdelar(toggle(stadsdelar, v))}
            placeholder={
              excludeStadsdelar
                ? t("excludeAreasNone")
                : narrowed
                  ? t("areaAllSelected")
                  : counts
                    ? t("areaWithListings")
                    : t("areaPickKommun")
            }
            searchable
          />
        </fieldset>

        <div>
          <label className="label" htmlFor="adress">{t("addressLabel")}</label>
          <input id="adress" name="adress" defaultValue={initial.adress ?? ""} placeholder={t("addressPlaceholder")} className="input" />
          <p className="mt-1 text-xs text-muted">{t("addressHelp")}</p>
        </div>
      </FilterSection>

      <div className="space-y-4">
        <FilterSection icon={Home} title={t("sections.home")}>
          <div className={`grid gap-3 ${compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4 lg:grid-cols-2"}`}>
            <Range label={t("rooms")} name="Rum" min={initial.minRum} max={initial.maxRum} step="0.5" />
            <Range label={t("areaM2")} name="Yta" min={initial.minYta} max={initial.maxYta} />
            <Range label={t("rentPerMonth")} name="Hyra" min={initial.minHyra} max={initial.maxHyra} step="100" />
            {info.hasFloor && <Range label={t("floor")} name="Vaning" min={initial.minVaning} max={initial.maxVaning} />}
          </div>

          {/* HomeQ lämnar inte ut balkong, hiss eller nyproduktion, och kryssrutor som
              alltid ger noll träffar är värre än inga kryssrutor alls. */}
          {info.hasAmenities && (
            <div className="grid gap-2 sm:grid-cols-2">
              <Check name="balkong" label={t("balcony")} checked={initial.balkong} />
              <Check name="hiss" label={t("elevator")} checked={initial.hiss} />
              <Check name="nyproduktion" label={t("newBuildOnly")} checked={initial.nyproduktion} />
            </div>
          )}
        </FilterSection>

        {(info.hasSpecialQueues || extra) && (
          <FilterSection icon={ListFilter} title={t("sections.listings")}>
            {/* Boplats Väst märker inte ut specialköer i annonserna, så där finns inget att välja bort. */}
            {info.hasSpecialQueues && (
              // Utfälld när någon specialkö redan är vald – annars syns inte att filtret
              // innehåller dem, till exempel när man kommer till en ny bevakning från
              // "Bevaka detta filter".
              <details
                open={!!(initial.inkluderaUngdom || initial.inkluderaStudent || initial.inkluderaSenior || initial.inkluderaKorttid)}
                className="field-box rounded-xl border border-line bg-surface p-3"
              >
                <summary className="cursor-pointer text-sm font-medium text-muted">{t("specialQueues")}</summary>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <Check name="inkluderaUngdom" label={t("includeYouth")} checked={initial.inkluderaUngdom} />
                  <Check name="inkluderaStudent" label={t("includeStudent")} checked={initial.inkluderaStudent} />
                  <Check name="inkluderaSenior" label={t("includeSenior")} checked={initial.inkluderaSenior} />
                  <Check name="inkluderaKorttid" label={t("includeShortTerm")} checked={initial.inkluderaKorttid} />
                </div>
              </details>
            )}
            {extra}
          </FilterSection>
        )}
      </div>
    </div>
  );
}

/**
 * Ett avsnitt i filtret: ram, lätt skugga och en egen rubrikrad, så att fälten som
 * hör ihop syns som en grupp. Stilen ligger i globals.css (`.filter-section`).
 */
function FilterSection({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <section className="filter-section rounded-2xl">
      <h3 className="filter-section__head flex items-center gap-2 px-4 py-2.5 text-sm font-semibold">
        <span className="grid size-6 place-items-center rounded-lg bg-accent-soft text-accent">
          <Icon className="size-3.5" aria-hidden />
        </span>
        {title}
      </h3>
      <div className="space-y-4 p-4">{children}</div>
    </section>
  );
}

/**
 * Rubriken över en väljare, med växeln för hur valen används: "Visa valda" (bara
 * de här) eller "Uteslut valda" (allt utom de här). Två knappar i stället för en
 * kryssruta, så att båda lägena syns och det inte går att missa vilket som gäller.
 *
 * "Rensa" bredvid rubriken tar bort fältets val och går tillbaka till "Visa
 * valda", utan att röra de andra fälten. Som övriga ändringar i formuläret gäller
 * det först när man söker; filterradens "Rensa" är den som nollställer allt direkt.
 */
function PickerHeading({
  label,
  exclude,
  onChange,
  selected,
  onClear,
}: {
  label: string;
  exclude: boolean;
  onChange: (exclude: boolean) => void;
  /** Antal val i fältet. Utan val finns inget att rensa, och knappen döljs. */
  selected: number;
  onClear: () => void;
}) {
  const t = useTranslations("filters");
  const option = (value: boolean, text: string) => {
    const on = exclude === value;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={on}
        onClick={() => onChange(value)}
        className={`rounded-md px-2.5 py-1 font-semibold transition ${
          on ? (value ? "bg-surface text-danger shadow-soft" : "bg-surface text-accent shadow-soft") : "text-muted hover:text-ink"
        }`}
      >
        {text}
      </button>
    );
  };
  return (
    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <span className="label mb-0!" aria-hidden>
          {label}
        </span>
        {selected > 0 && (
          <button
            type="button"
            onClick={onClear}
            aria-label={t("clearField", { field: label, count: selected })}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-muted transition hover:bg-subtle hover:text-ink"
          >
            <X className="size-3" /> {t("clear")}
          </button>
        )}
      </div>
      <div role="radiogroup" aria-label={t("modeLabel", { field: label })} className="inline-flex rounded-lg border border-line bg-subtle p-0.5 text-xs">
        {option(false, t("modeInclude"))}
        {option(true, t("modeExclude"))}
      </div>
    </div>
  );
}

function ChipPicker({
  options,
  selected,
  onToggle,
  placeholder,
  searchable,
  showCounts,
  exclude,
}: {
  options: { name: string; count: number }[];
  selected: string[];
  onToggle: (v: string) => void;
  placeholder: string;
  searchable?: boolean;
  showCounts?: boolean;
  /** Valen utesluts: de märks i varningsfärg och med överstrykning. */
  exclude?: boolean;
}) {
  const t = useTranslations("filters");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(selected.length > 0);
  const visible = options.filter((o) => !q || o.name.toLocaleLowerCase("sv").includes(q.toLocaleLowerCase("sv")));
  const countOf = (name: string) => options.find((o) => o.name === name)?.count ?? 0;

  return (
    <div className="field-box rounded-xl border border-line bg-surface p-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {selected.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onToggle(s)}
            className={`chip ${exclude ? "border-danger-line bg-danger-soft text-danger" : "border-accent-line bg-accent-soft text-accent hover:bg-accent-soft"}`}
          >
            <span className={exclude ? "line-through" : ""}>{s}</span>
            {showCounts && <CountBadge n={countOf(s)} active exclude={exclude} />}
            <span aria-hidden>×</span>
          </button>
        ))}
        <button type="button" onClick={() => setOpen(!open)} className="chip hover:border-accent-line-strong">
          {selected.length ? (open ? t("closePicker") : t("change")) : placeholder}
        </button>
      </div>
      {open && (
        <div className="mt-2 border-t border-line pt-2">
          {searchable && (
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("search")} className="input mb-2 py-1.5" />
          )}
          <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
            {visible.length === 0 && <span className="px-1 text-xs text-muted">{t("noResults")}</span>}
            {visible.map((o) => {
              const on = selected.includes(o.name);
              const empty = showCounts && o.count === 0;
              return (
                <button
                  key={o.name}
                  type="button"
                  onClick={() => onToggle(o.name)}
                  className={`chip transition ${
                    on
                      ? exclude
                        ? "border-danger-line bg-danger-soft text-danger"
                        : "border-accent-line-strong bg-accent-soft text-accent-strong"
                      : empty
                        ? "text-faint hover:border-line"
                        : "hover:border-accent-line-strong hover:text-ink"
                  }`}
                >
                  <span className={on && exclude ? "line-through" : ""}>{o.name}</span>
                  {showCounts && <CountBadge n={o.count} active={on} exclude={exclude} />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function CountBadge({ n, active, exclude }: { n: number; active?: boolean; exclude?: boolean }) {
  return (
    <span
      className={`ml-0.5 rounded-full px-1.5 text-[10px] font-semibold tabular-nums ${
        active ? (exclude ? "bg-danger-line text-danger" : "bg-brand-600 text-white") : n > 0 ? "bg-subtle text-muted" : "bg-subtle text-faint"
      }`}
    >
      {n}
    </span>
  );
}

function Range({ label, name, min, max, step }: { label: string; name: string; min?: number; max?: number; step?: string }) {
  const t = useTranslations("filters");
  return (
    <div>
      <span className="label">{label}</span>
      <div className="flex items-center gap-1.5">
        <input type="number" name={`min${name}`} defaultValue={min ?? ""} placeholder={t("min")} step={step} inputMode="decimal" className="input px-2.5 py-2" />
        <span className="text-muted">–</span>
        <input type="number" name={`max${name}`} defaultValue={max ?? ""} placeholder={t("max")} step={step} inputMode="decimal" className="input px-2.5 py-2" />
      </div>
    </div>
  );
}

export function Check({ name, label, checked, description }: { name: string; label: string; checked?: boolean; description?: string }) {
  return (
    <label className="field-box flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm transition has-checked:border-accent-line-strong has-checked:bg-accent-soft">
      <input type="checkbox" name={name} defaultChecked={!!checked} className="mt-0.5 size-4 accent-brand-600" />
      <span>
        <span className="font-medium">{label}</span>
        {description && <span className="block text-xs text-muted">{description}</span>}
      </span>
    </label>
  );
}
