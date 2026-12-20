"use client";

import { useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { BookmarkPlus, X } from "lucide-react";
import { normalizeSearch } from "@/lib/saved-search";
import { createSearchPreset, deleteSearchPreset, type SearchPresetDTO } from "@/lib/search-preset-actions";
import { useListingsNav } from "@/components/listings-nav";
import { ConfirmDialog } from "@/components/confirm-dialog";
import type { Market } from "@/lib/markets";

/**
 * Sparade sökningar i filterpanelen: ett klick växlar till en tidigare sökning med
 * alla dess filter och sorteringen. Hör till kön de sparades i, eftersom kommuner
 * och stadsdelar inte går att flytta mellan städer.
 *
 * Att välja en sökning går genom listans gemensamma navigering, så att den också
 * blir "senaste sökningen" i cookien och listan tonas ned medan den laddas.
 */
export function SearchPresets({
  market,
  items,
  setItems,
  onApplied,
  showTitle = true,
  className = "",
}: {
  market: Market;
  /** Ägs av filterpanelen: listan visas på två ställen och ska vara densamma i båda. */
  items: SearchPresetDTO[];
  setItems: React.Dispatch<React.SetStateAction<SearchPresetDTO[]>>;
  /** Anropas när en sparad sökning valts, så att panelen kan fällas ihop. */
  onApplied?: () => void;
  /** Rubriken utelämnas där en utfällningsrad ovanför redan bär namnet. */
  showTitle?: boolean;
  className?: string;
}) {
  const t = useTranslations("filters.presets");
  const { navigate, pendingHref } = useListingsNav();
  const current = normalizeSearch(useSearchParams().toString());
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, startSave] = useTransition();
  const [, startDelete] = useTransition();
  // Sökningen som väntar på bekräftelse. Ett × bredvid namnet är lätt att träffa
  // av misstag, och en borttagen sökning går inte att få tillbaka.
  const [toRemove, setToRemove] = useState<SearchPresetDTO | null>(null);
  const active = items.find((p) => p.query === current);

  function onSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startSave(async () => {
      const res = await createSearchPreset(market, name, current);
      if (!res.ok) {
        setError(t(`error.${res.error}`));
        return;
      }
      setItems((cur) => [...cur, res.preset]);
      setName("");
    });
  }

  return (
    <div className={`space-y-3 ${className}`}>
      {showTitle && <p className="label mb-0!">{t("title")}</p>}
      {items.length === 0 ? (
        <p className="text-sm text-muted">{t("empty")}</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5" aria-label={t("title")}>
          {items.map((p) => {
            const href = `/lagenheter?${p.query}`;
            const on = p.id === active?.id;
            return (
              <li
                key={p.id}
                className={`chip gap-0 p-0 ${on ? "border-accent-line-strong bg-accent-soft text-accent-strong" : ""} ${
                  pendingHref === href ? "animate-pulse" : ""
                }`}
              >
                <button
                  type="button"
                  aria-current={on || undefined}
                  onClick={() => {
                    if (!on) navigate(href);
                    onApplied?.();
                  }}
                  className="rounded-l-full py-1 pl-3 pr-1.5 font-medium hover:text-accent"
                >
                  {p.name}
                </button>
                <button
                  type="button"
                  aria-label={t("remove", { name: p.name })}
                  title={t("remove", { name: p.name })}
                  onClick={() => setToRemove(p)}
                  className="rounded-r-full py-1 pl-1 pr-2 text-muted hover:text-danger"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {/* Sparar det som står i adressen, alltså det som listan visar just nu. */}
      <form onSubmit={onSave} className="flex flex-wrap items-center gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          placeholder={t("namePlaceholder")}
          aria-label={t("nameLabel")}
          disabled={!current || !!active}
          className="input min-w-0 flex-1 py-1.5 text-sm sm:max-w-xs"
        />
        <button type="submit" disabled={saving || !current || !!active || !name.trim()} className="btn-secondary px-3 py-1.5 text-xs">
          <BookmarkPlus className="size-3.5" /> {saving ? t("saving") : t("save")}
        </button>
        <p className="w-full text-xs text-muted">{!current ? t("nothingToSave") : active ? t("alreadySaved", { name: active.name }) : t("hint")}</p>
      </form>
      {error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
      <ConfirmDialog
        open={!!toRemove}
        onClose={() => setToRemove(null)}
        onConfirm={() => {
          if (!toRemove) return;
          const id = toRemove.id;
          setItems((cur) => cur.filter((x) => x.id !== id));
          startDelete(() => deleteSearchPreset(id));
        }}
        title={t("removeTitle")}
        description={toRemove ? t("removeText", { name: toRemove.name }) : undefined}
        confirmLabel={t("removeConfirm")}
      />
    </div>
  );
}
