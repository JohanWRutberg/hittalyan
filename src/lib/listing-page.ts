/**
 * Annonsens egen sida hos oss, `/lagenheter/<id>`.
 *
 * Mail och push länkar hit i stället för direkt till förmedlingen, så att den som
 * klickar landar på hittalyan.se. Förmedlingens annons nås därifrån med en knapp.
 *
 * Id:t har formen `<marknad>:<id hos källan>` och kodas, eftersom kolonet och
 * källornas egna format (hexadecimala strängar m.m.) inte hör hemma rått i en adress.
 */
export const listingPath = (id: string) => `/lagenheter/${encodeURIComponent(id)}`;

/** Utloggade ser annonser först efter så här många timmar (PUBLIC_DELAY_HOURS, standard 24). */
export const PUBLIC_DELAY_HOURS = Math.max(0, Number(process.env.PUBLIC_DELAY_HOURS ?? 24) || 0);

/**
 * Vart man får skickas efter inloggning. Bara adresser på den egna sajten:
 * `//evil.example` och `/\evil.example` är i webbläsarens ögon andra domäner,
 * och en öppen omdirigering via inloggningen vore ett gåvopaket till nätfiskare.
 */
export function safeNext(next: unknown): string | null {
  if (typeof next !== "string") return null;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  return next;
}
