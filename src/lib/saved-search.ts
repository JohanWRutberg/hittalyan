import { filterSchema, type SearchParams } from "@/lib/filters";
import type { Market } from "@/lib/markets";

/**
 * Den senaste sökningen på /lagenheter – filter och sortering – sparad per kö.
 *
 * Filtret bor i adressen, och menyns länk "Lägenheter" pekar på /lagenheter utan
 * parametrar. Förut nollställdes därför sökningen så fort man gick till en annan
 * sida och tillbaka. Nu sparas den i en cookie, och när adressen saknar både filter
 * och sortering använder servern den sparade sökningen i stället.
 *
 * **Cookie och inte localStorage**, eftersom det är servern som hämtar listan: med
 * localStorage hade sidan först renderats ofiltrerad och sedan hämtats en gång till.
 *
 * Cookien skrivs i webbläsaren precis innan navigeringen (se `listings-nav.tsx`),
 * så att servern ser den nya sökningen redan i samma anrop. Det gör att "rensa"
 * fungerar: den navigerar till /lagenheter utan parametrar och skriver samtidigt en
 * tom sökning, så det gamla filtret kommer inte tillbaka.
 *
 * En per kö, eftersom kommuner och stadsdelar inte går att flytta mellan städer.
 */

const MAX_AGE_S = 60 * 60 * 24 * 90;

export const savedSearchCookie = (market: Market) => `hl_search_${market}`;

/** Parametrarna som räknas som en sökning. Allt annat (bevakning, sida) sparas inte. */
const SEARCH_KEYS = new Set<string>([...Object.keys(filterSchema.shape), "sort"]);

/** Plockar ut sökningen ur en adress, som en sorterad och normaliserad query-sträng. */
export function searchQueryOf(params: URLSearchParams | SearchParams): string {
  const src =
    params instanceof URLSearchParams
      ? params
      : new URLSearchParams(
          Object.entries(params).flatMap(([k, v]) => (v == null ? [] : (Array.isArray(v) ? v : [v]).map((x) => [k, x]))),
        );
  const out = new URLSearchParams();
  for (const [k, v] of src) if (SEARCH_KEYS.has(k) && v !== "") out.append(k, v);
  return out.toString();
}

/** Har adressen någon sökning alls? Utan den används den sparade. */
export const hasSearch = (sp: SearchParams) => searchQueryOf(sp) !== "";

/** Läser tillbaka en sparad sökning som sökparametrar. */
export function parseSavedSearch(value: string | undefined): SearchParams | null {
  if (!value) return null;
  // Värdet skrivs URL-kodat. Next avkodar det normalt redan; en okodad sökning
  // har alltid ett "=", en kodad aldrig.
  if (!value.includes("=")) {
    try {
      value = decodeURIComponent(value);
    } catch {
      return null;
    }
  }
  const q = new URLSearchParams(searchQueryOf(new URLSearchParams(value)));
  if (!q.size) return null;
  const sp: SearchParams = {};
  for (const key of new Set(q.keys())) {
    const all = q.getAll(key);
    sp[key] = all.length > 1 ? all : all[0];
  }
  return sp;
}

/** Sparar sökningen i en href till /lagenheter. Bara i webbläsaren. */
export function saveSearchFromHref(market: Market, href: string): void {
  if (typeof document === "undefined") return;
  const url = new URL(href, window.location.origin);
  if (url.pathname !== "/lagenheter") return;
  // En bevaknings träffar är inte en egen sökning och ska inte skriva över den.
  if (url.searchParams.has("bevakning")) return;
  const value = encodeURIComponent(searchQueryOf(url.searchParams));
  document.cookie = `${savedSearchCookie(market)}=${value}; path=/; max-age=${MAX_AGE_S}; samesite=lax`;
}

/**
 * Sökningen i en fast ordning, så att två adresser med samma filter och sortering
 * jämförs lika oavsett i vilken ordning parametrarna står. Används för de sparade
 * sökningarna (`SearchPreset`): både när de sparas och för att markera den som gäller.
 */
export function normalizeSearch(query: string): string {
  const q = new URLSearchParams(searchQueryOf(new URLSearchParams(query)));
  q.sort();
  return q.toString();
}
