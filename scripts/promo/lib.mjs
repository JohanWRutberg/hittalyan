/**
 * Gemensamt för inspelningen av reklamfilmen (se manuset i Claude Docs).
 *
 * Spelar in sajten i mobilvy, 1080×1920 (9:16), med Chrome DevTools-protokollets
 * skärmströmning i stället för Playwrights egen videoinspelning, som ger för låg
 * bildkvalitet för en annons. Varje bildruta sparas med sin tidsstämpel, och
 * ffmpeg bygger en video med jämn bildtakt av dem.
 *
 * Kräver en lokal server (`next start`) med demokontot. Kör sajten **utan**
 * RESEND_API_KEY och VAPID_PRIVATE_KEY, så att inget mail eller push går ut.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import dotenv from "dotenv";

/**
 * Demokontots inloggning ligger i `.env.promo` i projektets rot. Filen är bara
 * lokal (git ignorerar `.env*`) och skrivs när demokontot skapas.
 */
dotenv.config({ path: join(import.meta.dirname, "..", "..", ".env.promo"), quiet: true });

export const BASE = process.env.PROMO_BASE ?? "http://localhost:3000";
export const OUT = process.env.PROMO_OUT ?? join(process.env.HOME, "Movies", "hittalyan-reklamfilm");

/**
 * iPhone 8 Plus är 414×736 punkter, alltså exakt 9:16. Med den skalfaktorn blir
 * varje bildruta 1080×1920 utan beskärning.
 */
const VIEWPORT = { width: 414, height: 736 };
const SCALE = 1080 / 414;

/**
 * Tryckmarkören: en mjuk cirkel där tummen hade tryckt. Läggs in på varje sida.
 * Vit mot det mörka läget och mörk mot det ljusa – en vit cirkel försvinner mot
 * en vit sida.
 */
const TOUCH_SCRIPT = (theme) => {
  try {
    localStorage.setItem("hl_theme", theme);
  } catch {
    // Scen 1 är en lokal fil utan localStorage.
  }
  const c = theme === "light" ? "15,23,42" : "255,255,255";
  const [fill, ring, glow, pressed] = theme === "light" ? [0.16, 0.5, 0.18, 0.26] : [0.32, 0.75, 0.25, 0.45];
  const install = () => {
    if (document.getElementById("promo-touch")) return;
    const style = document.createElement("style");
    style.textContent = `
      #promo-touch { position: fixed; left: 0; top: 0; width: 46px; height: 46px; margin: -23px 0 0 -23px;
        border-radius: 999px; background: rgba(${c},${fill}); border: 2px solid rgba(${c},${ring});
        box-shadow: 0 0 18px rgba(${c},${glow}); pointer-events: none; z-index: 2147483647;
        opacity: 0; transform: scale(.6); transition: opacity .18s ease, transform .18s ease; }
      #promo-touch.on { opacity: 1; transform: scale(1); }
      #promo-touch.press { transform: scale(.82); background: rgba(${c},${pressed}); }
      /* Vercels verktygsfält och Nexts utvecklarmarkör ska aldrig synas i filmen. */
      vercel-live-feedback, nextjs-portal { display: none !important; }`;
    document.head.appendChild(style);
    const dot = document.createElement("div");
    dot.id = "promo-touch";
    document.body.appendChild(dot);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install);
  else install();
};

/** `theme` är sajtens läge i inspelningen: "dark" (huvudfilmen) eller "light". */
export async function launch({ login = true, theme = "dark" } = {}) {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: SCALE,
    isMobile: true,
    hasTouch: true,
    colorScheme: theme,
    locale: "sv-SE",
    timezoneId: "Europe/Stockholm",
  });
  await context.addInitScript(TOUCH_SCRIPT, theme);
  const page = await context.newPage();
  if (login) {
    const password = process.env.PROMO_DEMO_PASSWORD;
    if (!password) throw new Error("PROMO_DEMO_PASSWORD saknas");
    const res = await page.request.post(`${BASE}/api/auth/sign-in/email`, {
      data: { email: process.env.PROMO_DEMO_EMAIL ?? "demo@example.com", password },
      headers: { Origin: BASE },
    });
    if (!res.ok()) throw new Error(`Inloggningen misslyckades: ${res.status()}`);
  }
  return { browser, context, page };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Väntar tills sidan är klar och kartan (om den finns) har ritat sina rutor. */
export async function settle(page, ms = 1200) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await sleep(ms);
}

/**
 * Spelar in det som händer medan `action` körs, och skriver `<namn>.mp4` i OUT.
 * `lead` och `tail` är stillbild före och efter, som ger luft i klippningen.
 */
export async function record(page, name, action, { lead = 600, tail = 900 } = {}) {
  mkdirSync(OUT, { recursive: true });
  const tmp = join(OUT, `.frames-${name}`);
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });

  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on("Page.screencastFrame", async ({ data, metadata, sessionId }) => {
    frames.push({ data, t: metadata.timestamp });
    await cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined);
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1080, maxHeight: 1920, everyNthFrame: 1 });
  await sleep(lead);
  await action();
  await sleep(tail);
  const stopAt = Date.now() / 1000;
  await cdp.send("Page.stopScreencast");
  await cdp.detach();

  if (frames.length < 2) throw new Error(`${name}: för få bildrutor (${frames.length})`);
  // Varje bildruta står kvar tills nästa kommer; strömmen skickar bara när något ändrats.
  const lines = [];
  frames.forEach((f, i) => {
    const file = `f${String(i).padStart(5, "0")}.jpg`;
    writeFileSync(join(tmp, file), Buffer.from(f.data, "base64"));
    const next = frames[i + 1]?.t ?? Math.max(stopAt, f.t + 1 / 30);
    lines.push(`file '${file}'`, `duration ${Math.max(next - f.t, 0.001).toFixed(4)}`);
  });
  lines.push(`file 'f${String(frames.length - 1).padStart(5, "0")}.jpg'`);
  writeFileSync(join(tmp, "list.txt"), lines.join("\n"));

  const out = join(OUT, `${name}.mp4`);
  execFileSync("ffmpeg", [
    "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(tmp, "list.txt"),
    "-vf", "fps=30,scale=1080:1920:flags=lanczos,format=yuv420p",
    "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-movflags", "+faststart", out,
  ]);
  rmSync(tmp, { recursive: true, force: true });
  const seconds = frames.at(-1).t - frames[0].t;
  console.log(`${name}.mp4: ${frames.length} bildrutor på ${seconds.toFixed(1)} s`);
  return out;
}

/** Flyttar tryckmarkören till en punkt och visar den. */
async function touchAt(page, x, y) {
  await page.evaluate(([x, y]) => {
    const d = document.getElementById("promo-touch");
    if (!d) return;
    d.style.left = `${x}px`;
    d.style.top = `${y}px`;
    d.classList.add("on");
  }, [x, y]);
}

async function touchEnd(page) {
  await page.evaluate(() => document.getElementById("promo-touch")?.classList.remove("on", "press"));
}

/** Trycker på ett element med synlig markör: den syns, trycks ned, och tonar bort. */
export async function tap(page, locator, { hold = 160, after = 250 } = {}) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error("Elementet syns inte");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await touchAt(page, x, y);
  await sleep(260);
  await page.evaluate(() => document.getElementById("promo-touch")?.classList.add("press"));
  await sleep(hold);
  await page.touchscreen.tap(x, y);
  await page.evaluate(() => document.getElementById("promo-touch")?.classList.remove("press"));
  await sleep(after);
  await touchEnd(page);
}

/** Skriver text tecken för tecken, som en människa. */
export async function type(page, locator, text, delay = 70) {
  await locator.fill("");
  await locator.pressSequentially(text, { delay });
}

/**
 * Mjuk scroll med en markör som drar uppåt, som en tumme. `dy` i CSS-punkter,
 * positivt nedåt. Scrollningen görs i webbläsaren med en egen easing, så att den
 * blir jämn i varje bildruta.
 */
export async function swipe(page, dy, ms = 1400) {
  const vp = page.viewportSize();
  const x = vp.width * 0.62;
  const y0 = vp.height * (dy > 0 ? 0.72 : 0.32);
  await touchAt(page, x, y0);
  await sleep(180);
  await page.evaluate(
    ([dy, ms, y0, h]) =>
      new Promise((done) => {
        const start = window.scrollY;
        const t0 = performance.now();
        const dot = document.getElementById("promo-touch");
        const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
        const step = (now) => {
          const p = Math.min((now - t0) / ms, 1);
          window.scrollTo(0, start + dy * ease(p));
          // Tummen följer med en bit, men inte hela vägen – den släpper efter halva.
          if (dot) dot.style.top = `${y0 - Math.sign(dy) * Math.min(ease(Math.min(p * 2, 1)) * h * 0.35, Math.abs(dy))}px`;
          if (p < 1) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      }),
    [dy, ms, y0, vp.height],
  );
  await touchEnd(page);
}

/**
 * Sveper i sidled med ett riktigt finger, t.ex. i bildspelet på en annons. Går via
 * Chromes beröringshändelser, som blir pekarhändelser i sidan – samma väg som en
 * telefon, så att bilden följer fingret och glider på plats av sig själv.
 * `dx` i CSS-punkter, negativt åt vänster (nästa bild).
 */
export async function swipeX(page, x, y, dx, ms = 420) {
  const cdp = await page.context().newCDPSession(page);
  const point = (px) => [{ x: px, y, radiusX: 12, radiusY: 12, force: 1, id: 1 }];
  await touchAt(page, x, y);
  await sleep(220);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(x) });
  const steps = Math.max(8, Math.round(ms / 16));
  for (let i = 1; i <= steps; i++) {
    const p = i / steps;
    const px = x + dx * (1 - Math.pow(1 - p, 2));
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(px) });
    await page.evaluate((px) => {
      const d = document.getElementById("promo-touch");
      if (d) d.style.left = `${px}px`;
    }, px);
    await sleep(ms / steps);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
  await touchEnd(page);
}
