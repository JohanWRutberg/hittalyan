/**
 * Sidnummer att visa i en sidbläddring: första och sista sidan, ett fönster kring
 * den aktuella, och "…" för det som hoppas över. Utan fönstret blev det en knapp
 * per sida – hos HomeQ, med drygt sextusen annonser, runt hundra knappar.
 *
 * Används både av listan i webbläsaren och av den serverbläddrade utloggade listan.
 */
export function pageWindow(page: number, pages: number, around = 2): (number | "…")[] {
  const out: (number | "…")[] = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - page) <= around) out.push(p);
    else if (out[out.length - 1] !== "…") out.push("…");
  }
  return out;
}

/**
 * Sidnumret ur adressen som ett heltal från 1. Ett decimaltal hade gett Prisma en
 * `skip` med decimaler, och den avvisas med ett serverfel.
 */
export function pageParam(raw: unknown, max = 10_000): number {
  const n = Math.floor(Number(raw ?? 1));
  return Number.isFinite(n) ? Math.min(max, Math.max(1, n)) : 1;
}
