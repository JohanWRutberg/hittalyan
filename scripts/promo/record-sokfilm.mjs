/**
 * Spelar in sökfilmen: en sökning på en ort, scroll genom träffarna och in på den
 * första lägenheten på en viss gata – i ljust läge, i en enda tagning.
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
import { BASE, OUT, launch, record, settle, sleep, swipe, swipeX, tap } from "./lib.mjs";

/**
 * Sökningen: hela Vallentuna, utan område och antal rum. Den 18 december 2026 gav
 * det 26 träffar – Fornminnesvägen och Gärdesvägen i Vallentuna C först, sedan 19
 * nybyggda femmor på Gullrisvägen. En snävare sökning (Kristineberg, eller 3–5
 * rum) gav bara Gullrisvägen, och scrollningen visade samma hus om och om igen.
 */
const KOMMUN = "Vallentuna";

/**
 * Filmen går in på den första träffen på den här gatan – den åttonde, så att
 * scrollningen visar ett par andra hus först. Söks fram vid inspelningen, så att
 * en ny eller borttagen annons inte kräver ett nytt id här.
 */
const STREET = "Gullrisvägen";

/** Ungefär två kort: så långt scrollar varje svep. Ett kort åt gången tog för lång tid. */
const SWIPE_PX = 1050;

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
    await tap(page, form.getByRole("button", { name: "Alla kommuner" }), { after: 700 });
    await tap(page, form.getByRole("button", { name: new RegExp(`^${KOMMUN}\\b`) }).first(), { after: 800 });
    await tap(page, form.getByRole("button", { name: "Stäng" }).first(), { after: 700 });

    mark("sok");
    await tap(page, form.getByRole("button", { name: "Visa lägenheter" }), { after: 300 });
    await page.waitForURL(new RegExp(`kommuner=${KOMMUN}`));
    await settle(page, 2200);
    mark("traffar");

    // Den första träffen på gatan, och hur långt ned den ligger.
    const links = page.locator('a[href^="/lagenheter/stockholm"]');
    const href = await links.evaluateAll(
      (as, street) => as.find((a) => a.textContent.includes(street))?.getAttribute("href"),
      STREET,
    );
    if (!href) throw new Error(`Ingen träff på ${STREET} i ${KOMMUN}`);
    const card = page.locator(`a[href="${href}"]`).first();
    marks.annons = decodeURIComponent(href.split("/").pop());
    marks.adress = (await card.innerText()).match(new RegExp(`${STREET} \\d+\\w*`))?.[0];
    console.log(`Annonsen: ${marks.adress} (${marks.annons})`);
    const panel = await page.locator("[data-listings-panel]").evaluate((p) => p.offsetHeight);
    const target = await card.evaluate((a, panel) => a.closest("div").getBoundingClientRect().top + window.scrollY - panel - 70, panel);

    // Genom träffarna, två kort per svep, fram till gatan.
    mark("scroll");
    while (true) {
      const left = target - (await page.evaluate(() => window.scrollY));
      if (left <= SWIPE_PX * 1.3) {
        await swipe(page, left, 1700);
        break;
      }
      await swipe(page, SWIPE_PX, 1600);
      await sleep(450);
    }
    await sleep(1200);

    // Första trycket markerar huset på kartan, det andra öppnar annonsen.
    mark("markera");
    await tap(page, card, { after: 1300 });
    mark("oppna");
    await tap(page, card, { after: 0 });
    await page.waitForURL((url) => url.pathname === decodeURIComponent(href) || url.pathname === href);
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

    // Nyckeltalen, chansen och knappen till förmedlingen. Stannar innan sidfoten.
    mark("detaljer");
    await swipe(page, 330, 1600);
    await sleep(2600);
    mark("karta");
    await swipe(page, 300, 1600);
    await sleep(2200);
    mark("slut");
  }, { lead: LEAD, tail: 800 });

  writeFileSync(join(OUT, "sok-tagning.json"), JSON.stringify(marks, null, 2));
} finally {
  await browser.close();
}
