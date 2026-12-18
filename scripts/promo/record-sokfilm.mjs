/**
 * Spelar in sökfilmen: en sökning på ort, område och antal rum, scroll genom
 * träffarna och in på en av dem – i ljust läge, i en enda tagning.
 *
 *   node scripts/promo/record-sokfilm.mjs
 *
 * Skriver `sok-tagning.mp4` och `sok-tagning.json` i ~/Movies/hittalyan-reklamfilm.
 * JSON-filen har tidpunkten (sekunder in i klippet) för varje moment, så att
 * klippningen i edit.mjs kan läggas efter dem. Klippningen: `node
 * scripts/promo/edit.mjs sokfilm-30s`.
 *
 * Samma förutsättningar som record.mjs: en lokal server startad utan mail- och
 * push-nycklar (`RESEND_API_KEY= VAPID_PRIVATE_KEY= npx next start`) och
 * demokontot i den lokala databasen.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { BASE, OUT, launch, record, settle, sleep, swipe, swipeX, tap, type } from "./lib.mjs";

/**
 * Sökningen: Vallentuna, Kristineberg, 3–5 rum. Gav 19 nybyggda femmor på
 * Gullrisvägen den 18 december 2026, med sista dag att söka den 20 december.
 */
const SEARCH = { kommun: "Vallentuna", stadsdel: "Kristineberg", minRum: "3", maxRum: "5" };

/**
 * Annonsen filmen går in på: Gullrisvägen 21, 5 rok, 118 m², nyproduktion med
 * balkong och 18 bilder. Den nionde träffen, så scrollningen hinner visa åtta
 * andra först. Byt den när den gått ut.
 */
const FEATURED = "stockholm:310442";
const FEATURED_PATH = `/lagenheter/${encodeURIComponent(FEATURED)}`;

/** Ett kort i taget i bild, ungefär: så långt scrollar varje svep. */
const SWIPE_PX = 560;

const { browser, context, page } = await launch({ theme: "light" });
try {
  // Ingen sparad sökning: filmen börjar med en ofiltrerad lista.
  await context.clearCookies({ name: "hl_search_stockholm" });
  await page.goto(`${BASE}/lagenheter`);
  await settle(page, 3500);
  // Filterraden i bild, med kartan kvar ovanför.
  await page.evaluate(() => window.scrollTo(0, 420));
  await sleep(900);

  const marks = {};
  let t0 = 0;
  const LEAD = 600;
  const mark = (name) => {
    marks[name] = +((Date.now() - t0 + LEAD) / 1000).toFixed(2);
    console.log(`${name}: ${marks[name]} s`);
  };

  await record(page, "sok-tagning", async () => {
    t0 = Date.now();
    await sleep(800);
    mark("filter");
    await tap(page, page.getByText("Filter", { exact: true }).first(), { after: 800 });
    const form = page.locator("form").filter({ has: page.locator('input[name="kommuner"]') });

    // Ort
    mark("kommun");
    await tap(page, form.getByRole("button", { name: "Alla kommuner" }), { after: 600 });
    const search = form.getByPlaceholder("Sök…").first();
    if (await search.isVisible()) await type(page, search, SEARCH.kommun, 120);
    await sleep(400);
    await tap(page, form.getByRole("button", { name: new RegExp(`^${SEARCH.kommun}\\b`) }).first(), { after: 700 });
    await tap(page, form.getByRole("button", { name: "Stäng" }).first(), { after: 600 });

    // Område: skrivs i sökrutan, så att det syns att man kan leta bland många.
    mark("omrade");
    await tap(page, form.getByRole("button", { name: "Alla områden i valda kommuner" }), { after: 600 });
    const areaSearch = form.getByPlaceholder("Sök…").last();
    await tap(page, areaSearch, { after: 200 });
    await type(page, areaSearch, SEARCH.stadsdel.slice(0, 6), 140);
    await sleep(500);
    await tap(page, form.getByRole("button", { name: new RegExp(`^${SEARCH.stadsdel}\\b`) }).first(), { after: 700 });
    await tap(page, form.getByRole("button", { name: "Stäng" }).first(), { after: 600 });

    // Antal rum
    mark("rum");
    const minRum = form.locator('input[name="minRum"]');
    const maxRum = form.locator('input[name="maxRum"]');
    await tap(page, minRum, { after: 200 });
    await type(page, minRum, SEARCH.minRum, 160);
    await sleep(300);
    await tap(page, maxRum, { after: 200 });
    await type(page, maxRum, SEARCH.maxRum, 160);
    await sleep(500);
    await page.keyboard.press("Tab").catch(() => undefined);

    mark("sok");
    await tap(page, form.getByRole("button", { name: "Visa lägenheter" }), { after: 300 });
    await page.waitForURL(/minRum=3/);
    await settle(page, 2200);
    mark("traffar");

    // Genom träffarna, ett kort i taget, fram till Gullrisvägen 21.
    const card = page.locator(`a[href="${FEATURED_PATH}"]`).first();
    const panel = await page.locator("[data-listings-panel]").evaluate((p) => p.offsetHeight);
    const target = await card.evaluate((a, panel) => a.closest("div").getBoundingClientRect().top + window.scrollY - panel - 70, panel);
    mark("scroll");
    while (true) {
      const left = target - (await page.evaluate(() => window.scrollY));
      if (left <= SWIPE_PX * 1.4) {
        await swipe(page, left, 1700);
        break;
      }
      await swipe(page, SWIPE_PX, 1500);
      await sleep(650);
    }
    await sleep(1200);

    // Första trycket markerar huset på kartan, det andra öppnar annonsen.
    mark("markera");
    await tap(page, card, { after: 1300 });
    mark("oppna");
    await tap(page, card, { after: 0 });
    await page.waitForURL(new RegExp(encodeURIComponent(FEATURED)));
    await settle(page, 2600);
    mark("annonsen");

    // Bilderna: tre svep åt vänster.
    const box = await page.getByRole("button", { name: "Förstora bilden" }).first().boundingBox();
    const y = box.y + box.height / 2;
    await sleep(900);
    mark("bilder");
    for (let i = 0; i < 3; i++) {
      await swipeX(page, box.x + box.width * 0.78, y, -box.width * 0.6, 380);
      await sleep(1100);
    }

    // Nyckeltalen, chansen och knappen till förmedlingen.
    mark("detaljer");
    await swipe(page, 330, 1600);
    await sleep(2600);
    mark("karta");
    await swipe(page, 420, 1700);
    await sleep(2200);
    mark("slut");
  }, { lead: LEAD, tail: 800 });

  writeFileSync(join(OUT, "sok-tagning.json"), JSON.stringify(marks, null, 2));
} finally {
  await browser.close();
}
