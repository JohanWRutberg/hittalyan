/**
 * Samtycke till statistikcookies.
 *
 * Hitta Lyan sätter några cookies utan att fråga: inloggningens sessionscookie,
 * språkvalet, vald bostadsförmedling, senaste sökningen per kö och svaret i
 * cookierutan. De är nödvändiga för att tjänsten ska fungera och kräver inget
 * samtycke enligt ePrivacy-direktivet.
 *
 * Google Analytics är något annat: den kräver ett aktivt ja innan den läses in.
 * Därför laddas GA över huvud taget inte förrän användaren sagt ja, och rutan
 * visas bara när NEXT_PUBLIC_GA_ID faktiskt är satt – finns ingen mätning finns
 * inget att samtycka till.
 *
 * **Svaret ligger i en cookie som servern sätter** (`/api/consent`), inte i
 * localStorage som förut. Det gav två fel som båda fick rutan att "komma upp
 * hela tiden":
 *
 * - Servern kände inte till svaret och ritade rutan i varje sida. Den försvann
 *   först när JavaScript läst svaret – på en telefon hann den synas.
 * - Safari raderar allt som skript har sparat (localStorage och cookies satta med
 *   `document.cookie`) efter sju dagar utan besök. En cookie som servern satt
 *   får leva sin tid ut, här ett år.
 *
 * Gamla svar i localStorage flyttas över till cookien första gången (se
 * `CookieConsent`), så att ingen behöver svara igen.
 */

export const CONSENT_KEY = "hl_consent";
export const CONSENT_EVENT = "hl-consent-change";
/** Ett år. Därefter frågar vi igen. */
export const CONSENT_MAX_AGE = 365 * 24 * 60 * 60;

export type Consent = "granted" | "denied";

export const isConsent = (v: unknown): v is Consent => v === "granted" || v === "denied";

function readCookie(): Consent | null {
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${CONSENT_KEY}=([^;]*)`));
  const v = match ? decodeURIComponent(match[1]) : null;
  return isConsent(v) ? v : null;
}

/** Svar som sparades i localStorage innan cookien fanns. */
export function readLegacyConsent(): Consent | null {
  try {
    const v = window.localStorage.getItem(CONSENT_KEY);
    return isConsent(v) ? v : null;
  } catch {
    // Privat läge eller blockerad lagring: behandla som att inget valts.
    return null;
  }
}

export function readConsent(): Consent | null {
  if (typeof window === "undefined") return null;
  return readCookie() ?? readLegacyConsent();
}

/** Prenumeration för useSyncExternalStore: egen händelse plus andra flikar. */
export function subscribeConsent(onChange: () => void): () => void {
  window.addEventListener(CONSENT_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CONSENT_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Utan känt svar finns inget val på servern; rutan avgörs då i webbläsaren. */
export const consentServerSnapshot = (): Consent | null => null;

function writeCookie(value: Consent | null) {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = value
    ? `${CONSENT_KEY}=${value}; Path=/; Max-Age=${CONSENT_MAX_AGE}; SameSite=Lax${secure}`
    : `${CONSENT_KEY}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
}

/**
 * Låter servern sätta cookien på nytt. Den som skriptet satte gäller direkt,
 * men bara den från servern överlever Safaris sjudagarsgräns.
 */
export function persistConsent(value: Consent): void {
  fetch("/api/consent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ value }),
    keepalive: true,
  }).catch(() => {
    /* Cookien från skriptet gäller ändå, åtminstone ett tag. */
  });
}

function dropLegacy() {
  try {
    window.localStorage.removeItem(CONSENT_KEY);
  } catch {
    /* finns inget att ta bort */
  }
}

export function clearConsent(): void {
  writeCookie(null);
  dropLegacy();
  window.dispatchEvent(new CustomEvent(CONSENT_EVENT));
}

export function writeConsent(value: Consent): void {
  writeCookie(value);
  dropLegacy();
  persistConsent(value);
  window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: value }));
}
