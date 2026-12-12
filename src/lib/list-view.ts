import type { MapBounds } from "@/components/listings-map";

/**
 * Var man stod i annonslistan när man öppnade en annons: sida, kartutsnitt och
 * scrollläge. Korten öppnar annonsens sida i samma flik, och listans tillstånd
 * ligger i React (sidbläddringen sker i webbläsaren), så utan det här hade man
 * hamnat överst på sida 1 med hela kartan inramad varje gång man gick tillbaka.
 *
 * Sparas i sessionStorage när man klickar sig vidare och plockas – en gång – när
 * listan monteras igen, oavsett om man kommer tillbaka med webbläsarens bakåtknapp,
 * "Alla lägenheter" eller menyn.
 */
const KEY = "hl_list_view";

/** Äldre än så här är det inte längre "tillbaka", utan ett nytt besök. */
const MAX_AGE_MS = 30 * 60_000;

export interface ListView {
  /** Vilken träfflista läget gäller; se `listSignature`. */
  sig: string;
  /** Annonsens adress, så att tillbakalänken vet att den kom härifrån. */
  to: string;
  page: number;
  scrollY: number;
  followMap: boolean;
  onlyFavorites: boolean;
  bounds: MapBounds | null;
  at: number;
}

/**
 * Identifierar träfflistan: kö, antal och de första annonserna. Har en sökning
 * ändrats, eller nya annonser kommit in, stämmer den inte längre, och då är det
 * gamla sidnumret och scrollläget meningslösa.
 */
export function listSignature(market: string, listings: { id: string }[]): string {
  return [market, listings.length, ...listings.slice(0, 5).map((l) => l.id)].join("|");
}

export function saveListView(view: Omit<ListView, "at">) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...view, at: Date.now() }));
  } catch {
    // Privat läge eller full lagring: då blir det bara sida 1, inget mer.
  }
}

function read(): ListView | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const view = JSON.parse(raw) as ListView;
    return Date.now() - view.at < MAX_AGE_MS ? view : null;
  } catch {
    return null;
  }
}

/** Läget för just den här listan, om det finns. Tas bort när det lästs. */
export function takeListView(sig: string): ListView | null {
  const view = read();
  if (view) sessionStorage.removeItem(KEY);
  return view?.sig === sig ? view : null;
}

/** Kom man till annonsen på `pathname` från listan? Läser utan att ta bort. */
export function cameFromList(pathname: string): boolean {
  const view = read();
  if (!view) return false;
  const norm = (p: string) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  };
  return norm(view.to) === norm(pathname);
}
