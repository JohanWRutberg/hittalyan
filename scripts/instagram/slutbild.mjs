/**
 * Ritar slutbilden i Instagraminläggen: logotypens hus, namnet och adressen,
 * i sajtens mörka läge. Den sista bilden i varje karusell, samma varje gång.
 *
 * Bygger på reklamfilmens slutskylt (scripts/promo/slutskylt.html), fryst i
 * sitt sista läge, så att filmen och inläggen ser ut som samma avsändare.
 *
 *   node scripts/instagram/slutbild.mjs
 *
 * Skriver public/instagram/slutbild.jpg (1080×1080). Kör om skriptet i stället
 * för att redigera bilden – den är ett resultat, inte en källa.
 */
import { chromium } from "playwright";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);
const font = join(dirname(require.resolve("next/package.json")), "dist/next-devtools/server/font/geist-latin.woff2");
const fontFace = `@font-face { font-family: Geist; font-weight: 100 900; src: url(data:font/woff2;base64,${readFileSync(font).toString("base64")}) format("woff2"); }`;

// Kvadraten är 1080 px; sidan ritas i halva storleken med dubbel upplösning, så
// att måtten i slutskylten (gjord för en telefonskärm) får rätt proportioner.
const SIZE = 540;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE }, deviceScaleFactor: 1080 / SIZE });
await page.goto(`file://${join(root, "scripts/promo/slutskylt.html")}`);
await page.evaluate(({ fontFace }) => {
  const style = document.createElement("style");
  // Alla animationer i sitt slutläge: fönstren tända, texterna på plats.
  style.textContent = `${fontFace}
    *, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; }
    .card { margin-top: 0; }
    .offer { font-size: 21px; }
    .bio { margin-top: 14px; font-size: 15px; font-weight: 500; color: var(--muted); letter-spacing: -0.01em; }`;
  document.head.append(style);
  document.querySelector(".offer").textContent = "Vi säger till när din lägenhet dyker upp";
  const bio = document.createElement("p");
  bio.className = "bio";
  bio.textContent = "Länk i bio";
  document.querySelector(".card").append(bio);
}, { fontFace });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: join(root, "public/instagram/slutbild.jpg"), type: "jpeg", quality: 92 });
await browser.close();
console.log("Skrev public/instagram/slutbild.jpg");
