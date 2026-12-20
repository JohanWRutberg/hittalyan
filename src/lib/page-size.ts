/**
 * Hur många annonser som visas per sida. Valet är en ren webbläsarinställning:
 * det sparas i localStorage och skickas aldrig till servern, eftersom hela
 * träfflistan ändå finns i webbläsaren och sidbläddringen sker där.
 *
 * Samma mönster som cookie-samtycket i `consent.ts`: läses med
 * useSyncExternalStore, så att servern renderar standardvärdet och
 * webbläsaren tar över utan hydreringsvarning.
 */

/**
 * Alla är delbara med 12, så att en full sida slutar med en full rad oavsett
 * hur många kolumner rutnätet har (1, 2, 3 eller 4 beroende på skärm och
 * visning, se `LAYOUT_GRID`). Med 25 stod ett ensamt kort på sista raden.
 */
export const PAGE_SIZES = [12, 24, 48, 72, 96] as const;
export const DEFAULT_PAGE_SIZE = 24;

/** Tidigare val, som översätts till närmaste nya i stället för att nollställas. */
const LEGACY: Record<number, number> = { 10: 12, 25: 24, 50: 48, 75: 72, 100: 96 };

const KEY = "hl_page_size";
const EVENT = "hl-page-size-change";

export function readPageSize(): number {
  if (typeof window === "undefined") return DEFAULT_PAGE_SIZE;
  try {
    const stored = Number(window.localStorage.getItem(KEY));
    const n = LEGACY[stored] ?? stored;
    return (PAGE_SIZES as readonly number[]).includes(n) ? n : DEFAULT_PAGE_SIZE;
  } catch {
    // Privat läge eller blockerad lagring: kör vidare med standardvärdet.
    return DEFAULT_PAGE_SIZE;
  }
}

export function writePageSize(value: number): void {
  if (!(PAGE_SIZES as readonly number[]).includes(value)) return;
  try {
    window.localStorage.setItem(KEY, String(value));
  } catch {
    /* går inte att spara: valet gäller den här sidvisningen */
  }
  window.dispatchEvent(new CustomEvent(EVENT));
}

export function subscribePageSize(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export const pageSizeServerSnapshot = (): number => DEFAULT_PAGE_SIZE;
