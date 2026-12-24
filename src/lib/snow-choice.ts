/**
 * Om besökaren stängt av snön. Ligger i localStorage som utseendeläget: det behövs
 * bara i webbläsaren. Egen fil, så att klienten inte drar med sig säsongslogiken.
 */
const KEY = "hl_snow";
const EVENT = "hl-snow-change";

/** Gäller när lagringen är blockerad: valet ska ändå fungera tills sidan laddas om. */
let fallback = true;

export function readSnow(): boolean {
  try {
    return window.localStorage.getItem(KEY) !== "off";
  } catch {
    return fallback;
  }
}

export function writeSnow(on: boolean): void {
  fallback = on;
  try {
    if (on) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, "off");
  } catch {
    /* se fallback */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function subscribeSnow(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
