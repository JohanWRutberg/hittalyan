/**
 * Klipper ihop reklamfilmerna ur klippen som record.mjs spelat in: huvudfilmen
 * på 30 sekunder, kortversionen på 15, bumpern på 6 och i ljust läge sökfilmen på
 * 30 och bevakningsfilmen på 15.
 *
 *   node scripts/promo/edit.mjs                 alla filmer
 *   node scripts/promo/edit.mjs bumper-6s       bara en
 *
 * Filmerna hamnar i ~/Movies/hittalyan-reklamfilm/<namn>.mp4: 1080×1920,
 * 30 bilder/s, H.264, med texterna i bild och slutskylten inbrända. Ljudspåret är
 * tyst. Musiken läggs på i CapCut eller i plattformens eget bibliotek, eftersom
 * den måste vara licensierad för annonser (se manuset).
 *
 * Texterna och slutskylten ritas av Chromium med sajtens typsnitt (Geist) och
 * färger, så att de ser ut som sajten och inte som en videoredigerares mall.
 * Klippen behöver inte servern: allt läses från filerna i OUT.
 *
 * Tiderna nedan är valda efter klippen som spelades in i december 2026. Spelas en
 * scen in igen kan dess start och slut behöva flyttas.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { OUT } from "./lib.mjs";

const FPS = 30;
const W = 1080;
const H = 1920;
/** Samma vy som inspelningarna, så att en CSS-pixel i texterna motsvarar en i klippen. */
const VIEW = { width: 414, height: 736 };
const SCALE = W / VIEW.width;

/**
 * Filmerna, enligt manuset.
 *
 * `clips` i ordning. `from`/`to` är sekunder i källklippet, `speed` hur mycket
 * fortare det spelas. Varje klipps längd i filmen, (to − from) / speed, ska vara
 * ett helt antal bildrutor. "slutskylt" är slutskylten.html, där `endCard` säger om
 * erbjudandet ska stå med och hur mycket fortare animationen ska gå.
 *
 * `captions` är texterna i bild. `clip` är index i `clips`, `at` och `until`
 * sekunder in i det klippet (i filmens tid; `until` får gå in i nästa klipp), `top`
 * var rutan börjar i CSS-pixlar (vyn är 736 hög). Plattformarna lägger sina knappar
 * ungefär 96 px upptill och 153 px nedtill. Rutan är helt täckande: ffmpeg blandar
 * i YUV, och redan vid 96 % syntes rubrikerna under. `wide` gör rutan till ett band
 * över nästan hela bredden. Det används där texten ligger över en rubrik på sidan:
 * en smal ruta lät rubrikens ändar sticka ut.
 */
const FILMS = {
  "huvudfilm-30s": {
    clips: [
      { src: "scen1-uppdatera", from: 0.3, to: 3.1 },
      { src: "scen2-laddningshuset", from: 0.25, to: 2.45 },
      { src: "scen3b-mosaiken", from: 0.4, to: 8.4, speed: 2 },
      { src: "scen4-listan", from: 0.3, to: 7.7, speed: 2 },
      { src: "scen5-filter", from: 2.4, to: 10.4, speed: 2 },
      // Långsam inzoomning mot chansmätaren på kortet (y i bildpunkter i filmen).
      // Kortet går nästan kant i kant, så mer än ~8 % skär av texten på sidorna.
      { src: "scen6-chansen", from: 3.7, to: 6.7, zoom: { to: 1.08, y: 1150 } },
      // Slutar när Skapa bevakning trycks, innan listan med bevakningen syns.
      { src: "scen7-bevaka", from: 2.25, to: 7.45, speed: 2 },
      { src: "scen8-notisen", from: 1.35, to: 6.05 },
      { src: "slutskylt", from: 0, to: 3.0 },
    ],
    captions: [
      { clip: 0, at: 0.1, until: 2.8, top: 250, size: 34, html: "Hur många gånger har du uppdaterat bostadssajten <em>idag?</em>" },
      { clip: 1, at: 0.4, until: 2.2, top: 505, html: "Låt <em>Hitta Lyan</em> göra det." },
      {
        clip: 2, at: 0.15, until: 3.9, top: 100, wide: true,
        pre: "Stockholm · Boplats Väst · Boplats Syd · Uppsala · HomeQ", html: "<em>En lista.</em>",
      },
      { clip: 3, at: 0.15, until: 2.6, top: 136, wide: true, html: "Alla nya hyresrätter, <em>på kartan.</em>" },
      { clip: 4, at: 0.15, until: 3.0, top: 100, wide: true, html: "Bara det du <em>faktiskt</em> vill ha." },
      { clip: 5, at: 0.1, until: 3.0, top: 100, wide: true, html: "Se din chans – <em>mot din egen kötid.</em>" },
      { clip: 6, at: 0.1, until: 2.6, top: 132, wide: true, html: "Spara som <em>bevakning.</em>" },
      { clip: 7, at: 0.6, until: 3.3, top: 330, html: "Vi säger till när den <em>dyker upp.</em>" },
    ],
  },

  /** Problem, lösning, notis. Listan och filtret i högre tempo. */
  "kortversion-15s": {
    clips: [
      { src: "scen1-uppdatera", from: 0.3, to: 2.3 },
      { src: "scen4-listan", from: 0.3, to: 5.3, speed: 2.5 },
      // Från Filter till träffarna: kommun, rum, hyra, balkong och Sök.
      { src: "scen5-filter", from: 2.4, to: 11.4, speed: 3 },
      { src: "scen8-notisen", from: 1.35, to: 6.35 },
      { src: "slutskylt", from: 0, to: 3.0 },
    ],
    captions: [
      { clip: 0, at: 0.05, until: 2.0, top: 250, size: 34, html: "Trött på att uppdatera <em>bostadssajten?</em>" },
      { clip: 1, at: 0.1, until: 4.9, top: 136, wide: true, html: "5 köer. <em>Dina filter.</em>" },
      { clip: 3, at: 0.6, until: 3.3, top: 330, html: "Vi säger till när den <em>dyker upp.</em>" },
    ],
  },

  /**
   * Sökfilmen, i ljust läge: en sökning på Vallentuna, scroll förbi Fornminnesvägen
   * och Gärdesvägen och in på den första lägenheten på Gullrisvägen (nummer 11).
   * Längre, sammanhängande sekvenser än i huvudfilmen, ur en enda tagning
   * (record-sokfilm.mjs). Tiderna står i sok-tagning.json.
   *
   * Chansmätaren hämtar färska kötider på annonssidan och kan då säga något annat
   * än kortet i listan – Gullrisvägen 11 gick från "God chans" till "Liten chans".
   * Texten ovanpå säger därför inget om hur chansen ser ut.
   */
  "sokfilm-30s": {
    theme: "light",
    clips: [
      // Filtret: Vallentuna och Sök – till träffarna.
      { src: "sok-tagning", from: 1.0, to: 7.6, speed: 1.1 },
      // Genom träffarna, två kort per svep, fram till Gullrisvägen.
      { src: "sok-tagning", from: 7.6, to: 19.2, speed: 1.45 },
      // I normal fart: första trycket markerar huset på kartan, det andra öppnar.
      // Slutar innan laddningshuset syns.
      { src: "sok-tagning", from: 19.2, to: 21.6 },
      // Annonssidan, när den laddat klart: bilderna, nyckeltalen, chansen och
      // knappen till förmedlingen.
      { src: "sok-tagning", from: 22.5, to: 37.5, speed: 1.5 },
      { src: "slutskylt", from: 0, to: 3.6 },
    ],
    captions: [
      { clip: 0, at: 0.3, until: 5.8, top: 100, wide: true, html: "Välj ort – <em>och sök.</em>" },
      { clip: 1, at: 0.3, until: 4.5, top: 100, wide: true, html: "Alla träffar, <em>på kartan och i listan.</em>" },
      { clip: 3, at: 0.2, until: 5.6, top: 100, wide: true, html: "Bilder, hyra och yta – <em>på ett ställe.</em>" },
      { clip: 3, at: 6.2, until: 9.8, top: 100, wide: true, html: "Se din chans – <em>innan du söker.</em>" },
    ],
  },

  /**
   * Bevakningsfilmen, i ljust läge: listan, en sökning som sparas som bevakning,
   * listan med bevakningar och notisen när en lägenhet dyker upp. Klippen spelas
   * in med `PROMO_THEME=light node scripts/promo/record.mjs 4 7 8`.
   *
   * Texterna säger vad sajten gör, inte att den är bättre än någon annan: det
   * hade krävt att vi visste vad varje förmedling erbjuder.
   */
  "bevakning-15s": {
    theme: "light",
    clips: [
      // Kartan zoomar in och listan scrollar – slutar före korten utan bilder.
      { src: "scen4-listan-ljus", from: 0.4, to: 6.4, speed: 2.5 },
      // Namnet skrivs, formuläret scrollar och Skapa bevakning trycks.
      { src: "scen7-bevaka-ljus", from: 2.45, to: 7.45, speed: 2 },
      // Listan med bevakningar: mail och push på.
      { src: "scen7-bevaka-ljus", from: 7.6, to: 9.6 },
      // Notisen glider in och trycks. Slutar före annonssidans laddningsskelett.
      { src: "scen8-notisen-ljus", from: 1.0, to: 4.7 },
      // Annonssidan när chansen räknats om mot färska kötider.
      { src: "scen8-notisen-ljus", from: 6.0, to: 7.5 },
      { src: "slutskylt", from: 0, to: 2.9 },
    ],
    captions: [
      {
        // Två rader, så att rutan täcker raden under rubriken ("0 nya senaste dygnet",
        // inspelningens datum) ända tills listan scrollar.
        clip: 0, at: 0.1, until: 2.3, top: 114, size: 32, wide: true,
        pre: "Stockholm · Boplats Väst · Boplats Syd · Uppsala · HomeQ", html: "Alla köerna.<br><em>En lista.</em>",
      },
      { clip: 1, at: 0.1, until: 2.4, top: 100, wide: true, html: "Spara sökningen som <em>bevakning.</em>" },
      { clip: 2, at: 0.1, until: 1.95, top: 118, size: 32, wide: true, html: "Vi letar åt dig,<br><em>dygnet runt.</em>" },
      { clip: 3, at: 1.1, until: 3.5, top: 330, html: "Ny lägenhet? <em>Du får veta direkt.</em>" },
    ],
  },

  /** Påminnelse till dem som sett huvudfilmen: bara notisen och namnet. */
  "bumper-6s": {
    clips: [
      // Slutar på trycket: annonssidans laddningsskelett ser ut som ett fel om det blir sista bilden.
      { src: "scen8-notisen", from: 1.35, to: 4.75 },
      // Utan erbjudandet och i högre takt, så att adressen hinner stå still en stund.
      { src: "slutskylt", from: 0, to: 2.6, endCard: { offer: false, speed: 1.5 } },
    ],
    captions: [
      { clip: 0, at: 0.6, until: 3.0, top: 330, html: "Ny lägenhet i Täby park – <em>utan att du letade.</em>" },
    ],
  },
};

/** Typsnittet Next.js själv levererar Geist med, inbäddat så att sidorna kan läsas från disk. */
function geistFontFace() {
  const require = createRequire(import.meta.url);
  const font = join(dirname(require.resolve("next/package.json")), "dist/next-devtools/server/font/geist-latin.woff2");
  const data = readFileSync(font).toString("base64");
  return `@font-face { font-family: Geist; font-weight: 100 900; src: url(data:font/woff2;base64,${data}) format("woff2"); }`;
}

/**
 * Textrutornas färger: sajtens mörka eller ljusa läge (globals.css), efter filmen.
 * I ljust läge är rutan vit med en mjukare skugga – en mörk ruta mot en ljus sida
 * hade sett ut som ett annat program.
 */
const CAPTION_COLORS = {
  dark: { bg: "#0f1720", border: "rgba(95, 208, 182, 0.30)", shadow: "0 12px 32px rgba(0, 0, 0, 0.45)", ink: "#e6edf3", muted: "#94a3b8", accent: "#5fd0b6" },
  light: { bg: "#ffffff", border: "#b0e6d6", shadow: "0 12px 32px rgba(15, 23, 42, 0.16)", ink: "#0f172a", muted: "#64748b", accent: "#136558" },
};

function captionPage(fontFace, c, theme = "dark") {
  const k = CAPTION_COLORS[theme];
  return `<!doctype html><html lang="sv"><head><meta charset="utf-8"><style>
    ${fontFace}
    * { box-sizing: border-box; margin: 0; }
    html, body { background: transparent; width: ${VIEW.width}px; height: ${VIEW.height}px; overflow: hidden; }
    .cap {
      position: absolute; left: 50%; top: ${c.top}px; transform: translateX(-50%);
      width: max-content; max-width: 362px; padding: 13px 20px 15px; border-radius: 20px;
      background: ${k.bg}; border: 1px solid ${k.border};
      box-shadow: ${k.shadow};
      font-family: Geist, system-ui, sans-serif; color: ${k.ink}; text-align: center;
    }
    .cap.wide { left: 10px; right: 10px; width: auto; max-width: none; transform: none; }
    .pre { font-size: 13px; font-weight: 500; color: ${k.muted}; letter-spacing: -0.01em; margin-bottom: 6px; white-space: nowrap; }
    .main { font-size: ${c.size ?? 30}px; font-weight: 700; line-height: 1.12; letter-spacing: -0.025em; text-wrap: balance; }
    em { font-style: normal; color: ${k.accent}; }
  </style></head><body><div class="cap${c.wide ? " wide" : ""}">${c.pre ? `<div class="pre">${c.pre}</div>` : ""}<div class="main">${c.html}</div></div></body></html>`;
}

function ffmpeg(args) {
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args], { stdio: "inherit" });
}

const frames = (seconds) => Math.round(seconds * FPS);

async function renderEndCard(page, fontFace, clip, dir, theme = "dark") {
  const { offer = true, speed = 1 } = clip.endCard ?? {};
  mkdirSync(dir);
  await page.goto(pathToFileURL(join(import.meta.dirname, "slutskylt.html")).href);
  await page.addStyleTag({ content: fontFace });
  await page.evaluate((offer) => document.body.classList.toggle("utan-erbjudande", !offer), offer);
  await page.evaluate((light) => document.body.classList.toggle("ljus", light), theme === "light");
  await page.evaluate(() => document.fonts.ready);
  // Animationerna står still och flyttas fram en bildruta i taget.
  for (let f = 0; f < frames(clip.to); f++) {
    await page.evaluate((ms) => {
      for (const a of document.getAnimations()) {
        a.pause();
        a.currentTime = ms;
      }
    }, ((f * 1000) / FPS) * speed);
    await page.screenshot({ path: join(dir, `f${String(f).padStart(4, "0")}.png`) });
  }
  const out = `${dir}.mp4`;
  ffmpeg(["-framerate", String(FPS), "-i", join(dir, "f%04d.png"), "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", out]);
  return out;
}

async function makeFilm(name, { clips, captions, theme = "dark" }, page, fontFace) {
  const work = join(OUT, ".klipp", name);
  mkdirSync(work, { recursive: true });

  for (const c of clips) {
    const n = ((c.to - c.from) / (c.speed ?? 1)) * FPS;
    if (Math.abs(n - Math.round(n)) > 1e-6) throw new Error(`${name}, ${c.src}: ${n} bildrutor, inte ett heltal`);
  }

  // Texterna, som genomskinliga bilder i full storlek.
  for (const [i, c] of captions.entries()) {
    await page.setContent(captionPage(fontFace, c, theme));
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(work, `text${i}.png`), omitBackground: true });
  }

  // Varje klipp för sig: kapat, i rätt fart och med samma format, så att de går att sätta ihop.
  const parts = [];
  for (const [i, c] of clips.entries()) {
    const input = c.src === "slutskylt"
      ? await renderEndCard(page, fontFace, c, join(work, `slutskylt${i}`), theme)
      : join(OUT, `${c.src}.mp4`);
    const n = frames((c.to - c.from) / (c.speed ?? 1));
    const filters = [`setpts=(PTS-STARTPTS)/${c.speed ?? 1}`, `fps=${FPS}`];
    if (c.zoom) {
      // Dubbel upplösning före zoomningen; annars hackar bilden när utsnittet flyttas en hel bildpunkt i taget.
      const ease = `(3*pow(on/${n - 1},2)-2*pow(on/${n - 1},3))`;
      filters.push(
        `scale=${W * 2}:${H * 2}:flags=lanczos`,
        `zoompan=z='1+${c.zoom.to - 1}*${ease}':x='iw/2-iw/zoom/2':y='min(max(${c.zoom.y * 2}-ih/zoom/2,0),ih-ih/zoom)':d=1:s=${W}x${H}:fps=${FPS}`,
      );
    }
    // Alla delar till samma färgomfång (TV, 16–235). Inspelningarna är JPEG-bilder
    // i fullt omfång, slutskylten är det inte, och den sammansatta filmen ärver
    // första delens märkning: slutskylten visades då urblekt – den ljusa blev grå
    // och den mörka gråsvart.
    filters.push(`scale=${W}:${H}:flags=lanczos:out_range=tv`, "setsar=1", "format=yuv420p");
    const part = join(work, `del${i}.mp4`);
    ffmpeg([
      "-ss", String(c.from), "-t", String(c.to - c.from + 0.2), "-i", input,
      "-vf", filters.join(","), "-frames:v", String(n), "-an",
      "-c:v", "libx264", "-preset", "medium", "-crf", "12", "-r", String(FPS), "-color_range", "tv", part,
    ]);
    parts.push({ part, start: 0, length: n / FPS });
  }
  let t = 0;
  for (const p of parts) {
    p.start = t;
    t += p.length;
  }

  writeFileSync(join(work, "delar.txt"), parts.map((p) => `file '${p.part}'`).join("\n"));

  // Texterna läggs ovanpå med en kort intoning och en liten rörelse uppåt.
  const inputs = ["-f", "concat", "-safe", "0", "-i", join(work, "delar.txt")];
  const graph = [];
  let last = "0:v";
  captions.forEach((c, i) => {
    const from = parts[c.clip].start + c.at;
    const to = parts[c.clip].start + c.until;
    const d = to - from;
    inputs.push("-loop", "1", "-framerate", String(FPS), "-t", d.toFixed(3), "-i", join(work, `text${i}.png`));
    graph.push(
      `[${i + 1}:v]format=rgba,fade=t=in:st=0:d=0.22:alpha=1,fade=t=out:st=${(d - 0.2).toFixed(3)}:d=0.2:alpha=1,setpts=PTS-STARTPTS+${from.toFixed(3)}/TB[t${i}]`,
      `[${last}][t${i}]overlay=x=0:y='if(lt(t-${from.toFixed(3)},0.3),26*pow(1-(t-${from.toFixed(3)})/0.3,2),0)':eval=frame:eof_action=pass:enable='between(t,${from.toFixed(3)},${to.toFixed(3)})'[v${i}]`,
    );
    last = `v${i}`;
  });
  graph.push(`[${last}]format=yuv420p[ut]`);

  const film = join(OUT, `${name}.mp4`);
  ffmpeg([
    ...inputs,
    "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
    "-filter_complex", graph.join(";"),
    "-map", "[ut]", "-map", `${captions.length + 1}:a`, "-t", t.toFixed(3),
    "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-maxrate", "15M", "-bufsize", "30M",
    "-profile:v", "high", "-r", String(FPS), "-color_range", "tv", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", film,
  ]);
  console.log(`${film} (${t.toFixed(2)} s)`);
}

async function main() {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(FILMS);
  const unknown = names.filter((n) => !FILMS[n]);
  if (unknown.length) throw new Error(`Okänd film: ${unknown.join(", ")}. Finns: ${Object.keys(FILMS).join(", ")}`);

  rmSync(join(OUT, ".klipp"), { recursive: true, force: true });
  const fontFace = geistFontFace();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: SCALE });
  try {
    for (const name of names) await makeFilm(name, FILMS[name], page, fontFace);
  } finally {
    await browser.close();
  }
  if (!process.env.PROMO_KEEP) rmSync(join(OUT, ".klipp"), { recursive: true, force: true });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
