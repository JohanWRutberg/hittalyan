/**
 * Spelar in scen 1–8 i reklamfilmen, en mp4 per scen i ~/Movies/hittalyan-reklamfilm.
 *
 *   node scripts/promo/record.mjs          alla scener
 *   node scripts/promo/record.mjs 3 5      bara scen 3 och 5
 *   PROMO_THEME=light node scripts/promo/record.mjs 4 7 8
 *                                          i ljust läge, som scen4-listan-ljus.mp4 osv.
 *
 * Förutsätter en lokal server på :3000, startad utan mail- och push-nycklar:
 *   RESEND_API_KEY= VAPID_PRIVATE_KEY= npx next start
 * och demokontot (Sara Lind, Pro, kötid 2018) i den lokala databasen, med
 * inloggningen i `.env.promo` (se lib.mjs).
 *
 * Scenerna spelas in med marginal före och efter. Klippningen görs i CapCut.
 */
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { BASE, launch, record, settle, sleep, swipe, tap, type } from "./lib.mjs";

/**
 * Filtret i manuset: Täby, 1–1,5 rum, max 12 000 kr, balkong. Gav fyra annonser i
 * Täby park, alla med bilder, den 17 december 2026. `maxRum` skrivs med punkt:
 * sifferfältet släpper inte igenom ett kommatecken, och "1,5" blev 15.
 */
const FILTER = { kommun: "Täby", minRum: "1", maxRum: "1.5", maxHyra: "12000" };
const WATCH_NAME = "Täby park med balkong";
/**
 * Samma filter som adress. Varje scen startar en ny webbläsare utan den sparade
 * sökningen, så scen 6–8 får filtret direkt i adressen.
 */
const FILTER_QUERY = new URLSearchParams({
  kommuner: FILTER.kommun,
  minRum: FILTER.minRum,
  maxRum: FILTER.maxRum,
  maxHyra: FILTER.maxHyra,
  balkong: "on",
}).toString();
/**
 * Annonsen filmen visar i scen 6 och 8: Tränsgatan 14 i Täby park, 1,5 rok med
 * balkong och 32 bilder, där demokontot har "Utmärkt chans". Byt den när den gått
 * ut – find-listing.ts letar fram nya kandidater.
 */
const FEATURED = "stockholm:310793";
const FEATURED_PATH = `/lagenheter/${encodeURIComponent(FEATURED)}`;

/** Sajtens läge i inspelningen. Ljusa klipp får "-ljus" sist i namnet, så att de mörka finns kvar. */
const THEME = process.env.PROMO_THEME === "light" ? "light" : "dark";
const clip = (name) => (THEME === "light" ? `${name}-ljus` : name);

const scenes = {
  /** Någon uppdaterar en suddig lista om och om igen. Ren grafik, ingen sajt. */
  async 1({ page }) {
    await page.goto(pathToFileURL(join(import.meta.dirname, "scen1.html")).href);
    await sleep(300);
    await record(page, clip("scen1-uppdatera"), async () => {
      for (let i = 0; i < 3; i++) {
        await page.evaluate(() => window.pull(1050));
        await sleep(120);
      }
    }, { lead: 300, tail: 400 });
  },

  /** Laddningshuset, stort, mitt på en mörk skärm. Samma SVG och animation som sajten. */
  async 2({ page }) {
    await page.goto(`${BASE}/om-oss`);
    await settle(page, 800);
    await record(page, clip("scen2-laddningshuset"), async () => {
      await page.evaluate(() => {
        const wrap = document.createElement("div");
        wrap.style.cssText = "position:fixed;inset:0;z-index:2147483646;display:grid;place-items:center;background:var(--color-canvas, #0d1218)";
        wrap.innerHTML = `
          <span style="position:relative;display:grid;place-items:center;width:62vw;height:62vw">
            <span class="bl-halo" style="position:absolute;inset:0;border-radius:999px;background:var(--color-accent-soft);filter:blur(28px)"></span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"
                 class="text-accent" style="position:relative;width:44vw;height:44vw;overflow:visible">
              <path class="bl-outline" pathLength="1" d="M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" />
              <path class="bl-outline bl-wing" pathLength="1" d="M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2" />
              <path class="bl-light" style="--i:0" d="M14 21v-3a2 2 0 0 0-4 0v3" />
              <path class="bl-light" style="--i:1" d="M10 12h4" />
              <path class="bl-light" style="--i:2" d="M10 8h4" />
            </svg>
          </span>`;
        document.body.appendChild(wrap);
      });
      await sleep(5800); // två varv av animationen; klipp det som passar
    }, { lead: 200, tail: 200 });
  },

  /** Startsidan och mosaikkartan: de fem köerna tänds en i taget. */
  async 3({ page }) {
    await page.goto(`${BASE}/`);
    await settle(page, 1500);
    const map = page.locator("svg.w-28").first();
    const order = await probeAreas(page, map);
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(500);
    await record(page, clip("scen3-startsidan"), async () => {
      await sleep(900);
      const box = await map.boundingBox();
      const vp = page.viewportSize();
      await swipe(page, box.y + box.height / 2 - vp.height / 2, 1500);
      await sleep(500);
      // Första trycket pekar ut kön, rubriken säger vilken.
      await tapAreas(page, map, order, 650);
      await sleep(1200);
    });
  },

  /**
   * Närbild av mosaikkartan. På en telefon är kartan bara 112 punkter bred, för
   * liten för film, så den ritas större här. Annars samma tryck som i scen 3.
   */
  async "3b"({ page }) {
    await page.goto(`${BASE}/`);
    await settle(page, 1500);
    const map = page.locator("svg.w-28").first();
    const order = await probeAreas(page, map);
    await map.evaluate((svg) => {
      // Kartan över köknapparna i stället för bredvid, och stor.
      svg.parentElement.style.flexDirection = "column";
      svg.style.width = "250px";
      svg.scrollIntoView({ block: "center" });
    });
    await sleep(900);
    await record(page, clip("scen3b-mosaiken"), async () => {
      await tapAreas(page, map, order, 700);
      await sleep(1500);
    });
  },

  /** Listan med karta: scroll genom korten, sedan in på kartan. */
  async 4({ page, context }) {
    await context.clearCookies({ name: "hl_search_stockholm" });
    await page.goto(`${BASE}/lagenheter`);
    await settle(page, 3500);
    await record(page, clip("scen4-listan"), async () => {
      await sleep(700);
      await tap(page, page.getByRole("button", { name: "Zoom in" }), { after: 500 });
      await tap(page, page.getByRole("button", { name: "Zoom in" }), { after: 900 });
      await swipe(page, 900, 1800);
      await sleep(500);
      await swipe(page, 1100, 2000);
      await sleep(600);
    });
  },

  /** Filtret: Täby, 1–1,5 rum, max 12 000 kr, balkong – och träffarna. */
  async 5({ page, context }) {
    await context.clearCookies({ name: "hl_search_stockholm" });
    await page.goto(`${BASE}/lagenheter`);
    await settle(page, 3500);
    // Börja med filterraden i bild, utan att kartan försvinner helt.
    await page.evaluate(() => window.scrollTo(0, 420));
    await sleep(800);
    await record(page, clip("scen5-filter"), async () => {
      await tap(page, page.getByText("Filter", { exact: true }).first(), { after: 700 });
      const form = page.locator("form").filter({ has: page.locator('input[name="kommuner"]') });
      await tap(page, form.getByRole("button", { name: "Alla kommuner" }), { after: 400 });
      // Sökrutan finns bara när listan är lång; Stockholm har ett tjugotal kommuner.
      const search = form.getByPlaceholder("Sök…");
      if (await search.isVisible()) await type(page, search, FILTER.kommun, 90);
      await sleep(300);
      await tap(page, form.getByRole("button", { name: new RegExp(`^${FILTER.kommun}\\b`) }).first(), { after: 500 });
      await tap(page, form.getByRole("button", { name: "Stäng" }).first(), { after: 400 });
      await tap(page, form.locator('input[name="minRum"]'));
      await type(page, form.locator('input[name="minRum"]'), FILTER.minRum);
      await tap(page, form.locator('input[name="maxRum"]'));
      await type(page, form.locator('input[name="maxRum"]'), FILTER.maxRum);
      await tap(page, form.locator('input[name="maxHyra"]'));
      await type(page, form.locator('input[name="maxHyra"]'), FILTER.maxHyra);
      await page.keyboard.press("Tab").catch(() => undefined);
      await tap(page, form.getByText("Balkong", { exact: true }), { after: 400 });
      await tap(page, form.getByRole("button", { name: "Visa lägenheter" }), { after: 300 });
      await settle(page, 2500);
    });
  },

  /**
   * Chansmätaren på FEATURED. Bedömningen är ärlig – den visar det sajten faktiskt
   * säger – men filmen visar en annons där svaret är bra.
   */
  async 6({ page }) {
    await page.goto(`${BASE}/lagenheter?${FILTER_QUERY}`);
    await settle(page, 3500);
    const chip = featuredCard(page).getByText(/^(Utmärkt|Mycket god|God) chans$/).first();
    const box = await chip.boundingBox();
    if (!box) throw new Error(`${FEATURED} har inte god chans eller finns inte i träffarna – byt FEATURED`);
    const vp = page.viewportSize();
    // Börja med bilden på kortet i bild, och scrolla ned så att chansen hamnar mitt på skärmen.
    await page.evaluate((y) => window.scrollTo(0, y), Math.max(box.y - vp.height * 0.55 - 240, 0));
    await sleep(900);
    await record(page, clip("scen6-chansen"), async () => {
      await sleep(1200);
      await swipe(page, 130, 1400);
      await sleep(2600);
    });
  },

  /** Bevaka: formuläret fylls i med sökningen, får ett namn och sparas. */
  async 7({ page }) {
    await page.goto(`${BASE}/lagenheter?${FILTER_QUERY}`);
    await settle(page, 3500);
    await page.evaluate(() => window.scrollTo(0, 420));
    await sleep(800);
    await record(page, clip("scen7-bevaka"), async () => {
      await tap(page, page.getByRole("link", { name: /Bevaka/ }).first(), { after: 300 });
      await page.waitForURL(/bevakningar\/ny/);
      await settle(page, 1200);
      const name = page.locator("input#name");
      await tap(page, name);
      await type(page, name, WATCH_NAME, 65);
      await sleep(400);
      await swipe(page, 900, 1600);
      await tap(page, page.getByRole("button", { name: /Skapa bevakning/ }), { after: 300 });
      // Listan med bevakningar, där den nya står med mail och push påslagna.
      await settle(page, 3200);
    });
  },
  /**
   * Notisen: skärmen vilar, en notis om annonsen från scen 6 glider in, och ett
   * tryck öppnar annonssidan. Ingen telefon behövs – notisen ritas här, men
   * texten räknas fram med samma funktion som en riktig notis (push-text.ts).
   * Utseendet är neutralt med flit och härmar inget särskilt operativsystem.
   */
  async 8({ page }) {
    await page.goto(`${BASE}/lagenheter?${FILTER_QUERY}`);
    await settle(page, 3000);
    // Samma annons som i scen 6.
    const push = JSON.parse(
      execFileSync("npx", ["tsx", join(import.meta.dirname, "push-text.ts"), FEATURED], { encoding: "utf8" }).trim().split("\n").pop(),
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(600);

    await record(page, clip("scen8-notisen"), async () => {
      await sleep(500);
      await page.evaluate((push) => {
        const veil = document.createElement("div");
        veil.style.cssText =
          "position:fixed;inset:0;z-index:2147483645;background:rgba(6,10,14,.62);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);opacity:0;transition:opacity .5s ease";
        const banner = document.createElement("a");
        banner.id = "promo-banner";
        banner.href = push.path;
        // I ljust läge en ljus notis mot den mörka slöjan, annars en mörk.
        const light = push.theme === "light";
        banner.style.cssText =
          "position:fixed;left:8px;right:8px;top:12px;z-index:2147483646;display:flex;gap:12px;align-items:flex-start;padding:12px 14px;" +
          (light
            ? "border-radius:22px;background:rgba(250,252,253,.97);border:1px solid rgba(15,23,42,.08);box-shadow:0 14px 44px rgba(0,0,0,.35);color:#0f172a;"
            : "border-radius:22px;background:rgba(36,44,54,.96);border:1px solid rgba(255,255,255,.09);box-shadow:0 14px 44px rgba(0,0,0,.55);color:#fff;") +
          "text-decoration:none;font-family:inherit;transform:translateY(-150%);transition:transform .6s cubic-bezier(.2,.9,.25,1.08)";
        banner.innerHTML = `
          <img src="/icon-192.png" alt="" style="width:40px;height:40px;border-radius:10px;flex:none;margin-top:2px">
          <span style="flex:1;min-width:0;display:block">
            <span style="display:flex;justify-content:space-between;font-size:12px;letter-spacing:.03em;color:${light ? "rgba(15,23,42,.5)" : "rgba(255,255,255,.55)"}">
              <span>HITTA LYAN</span><span>nu</span>
            </span>
            <span style="display:block;font-weight:600;font-size:15px;line-height:1.3;margin-top:2px"></span>
            <span style="display:block;font-size:14px;line-height:1.35;color:${light ? "rgba(15,23,42,.72)" : "rgba(255,255,255,.78)"};margin-top:1px"></span>
          </span>`;
        const [title, body] = banner.querySelectorAll("span > span[style*='display:block']");
        title.textContent = push.title;
        body.textContent = push.body;
        document.body.append(veil, banner);
        requestAnimationFrame(() => (veil.style.opacity = "1"));
        setTimeout(() => (banner.style.transform = "translateY(0)"), 900);
      }, { ...push, theme: THEME });
      await sleep(3200);
      // Trycket navigerar, så markören rörs inte efteråt: sidan den låg på är borta.
      const box = await page.locator("#promo-banner").boundingBox();
      const x = box.x + box.width * 0.45;
      const y = box.y + box.height / 2;
      await page.evaluate(([x, y]) => {
        const d = document.getElementById("promo-touch");
        Object.assign(d.style, { left: `${x}px`, top: `${y}px` });
        d.classList.add("on");
      }, [x, y]);
      await sleep(320);
      await page.evaluate(() => document.getElementById("promo-touch").classList.add("press"));
      await sleep(160);
      await Promise.all([page.waitForURL(/\/lagenheter\/stockholm/), page.touchscreen.tap(x, y)]);
      await settle(page, 2500);
      await swipe(page, 380, 1800);
      await sleep(1800);
    });
  },
};

/** Mitten av ett områdes synliga rutor i mosaiken – där tummen ska träffa. */
async function areaCenter(area) {
  return area.evaluate((g) => {
    const rects = [...g.querySelectorAll("rect.mosaic-tile")].map((r) => r.getBoundingClientRect());
    const xs = rects.map((r) => r.x + r.width / 2);
    const ys = rects.map((r) => r.y + r.height / 2);
    // Närmast medelpunkten, så att punkten alltid ligger på en egen ruta.
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let best = 0;
    rects.forEach((_, i) => {
      if (Math.hypot(xs[i] - mx, ys[i] - my) < Math.hypot(xs[best] - mx, ys[best] - my)) best = i;
    });
    return { x: xs[best], y: ys[best] };
  });
}

/** Ordningen köerna tänds i. Stockholm först, eftersom filmen handlar om Stockholm. */
const AREA_ORDER = ["Stockholm", "Uppsala", "Väst", "Syd"];

/**
 * Tar reda på vilket område i mosaiken som är vilken kö, genom att trycka på dem
 * en gång och läsa rubriken ovanför kartan. Görs före inspelningen; sidan laddas
 * om efteråt så att kartan börjar från början.
 */
/** Kortet för FEATURED i träfflistan: det minsta element som har både länken och en chansbedömning. */
function featuredCard(page) {
  return page
    .locator("div")
    .filter({ has: page.locator(`a[href="${FEATURED_PATH}"]`) })
    .filter({ hasText: / chans/ })
    .last();
}

async function probeAreas(page, map) {
  const areas = map.locator("g.cursor-pointer");
  const count = await areas.count();
  const card = map.locator("xpath=ancestor::div[contains(@class,'rounded-3xl')][1]");
  const heading = card.locator("p").first();
  // Ett tryck utanför skärmen gör ingenting, så kartan måste synas först.
  await map.evaluate((svg) => svg.scrollIntoView({ block: "center" }));
  await sleep(300);
  const found = [];
  let previous = await heading.innerText();
  for (let i = 1; i < count; i++) {
    const { x, y } = await areaCenter(areas.nth(i));
    await page.touchscreen.tap(x, y);
    // Vänta tills rubriken bytts, annars läses förra områdets namn.
    for (let tries = 0; tries < 30 && (await heading.innerText()) === previous; tries++) await sleep(50);
    previous = await heading.innerText();
    const rank = AREA_ORDER.findIndex((n) => previous.includes(n));
    found.push({ i, rank: rank === -1 ? AREA_ORDER.length : rank });
  }
  await page.reload();
  await settle(page, 1500);
  return found.sort((a, b) => a.rank - b.rank).map((f) => f.i);
}

async function tapAreas(page, map, order, after) {
  const areas = map.locator("g.cursor-pointer");
  // Den rikstäckande kön (HomeQ) är första gruppen och täcker hela landet; den tas sist.
  for (const i of order) {
    const { x, y } = await areaCenter(areas.nth(i));
    await tapPoint(page, x, y);
    await sleep(after);
  }
  // HomeQ: tryck högt upp i landet, där inga andra områden ligger.
  const box = await map.boundingBox();
  await tapPoint(page, box.x + box.width * 0.62, box.y + box.height * 0.12);
}

async function tapPoint(page, x, y) {
  await page.evaluate(([x, y]) => {
    const d = document.getElementById("promo-touch");
    d.style.left = `${x}px`;
    d.style.top = `${y}px`;
    d.classList.add("on");
  }, [x, y]);
  await sleep(260);
  await page.touchscreen.tap(x, y);
  await sleep(250);
  await page.evaluate(() => document.getElementById("promo-touch")?.classList.remove("on"));
}

const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(scenes);
for (const n of wanted) {
  const scene = scenes[n];
  if (!scene) throw new Error(`Okänd scen: ${n}`);
  const session = await launch({ login: n !== "1", theme: THEME });
  try {
    await scene(session);
  } finally {
    await session.browser.close();
  }
}
