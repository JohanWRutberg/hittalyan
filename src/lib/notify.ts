import webpush from "web-push";
import { Resend } from "resend";
import { after } from "next/server";
import type { Listing, PushSubscription as PushSub, Watch } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDate, formatKr, formatRum, formatVaning, formatYta } from "@/lib/format";
import { translatorFor, localeOf } from "@/i18n/messages";
import type { Locale } from "@/i18n/config";
import { marketInfo, marketOf } from "@/lib/markets";
import { listingPath } from "@/lib/listing-page";

const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

/**
 * Annonsens sida hos oss. Mail och push leder hit, inte direkt till förmedlingen,
 * så att den som klickar landar på hittalyan.se. Förmedlingens annons nås därifrån,
 * och i mailet dessutom via en diskret länk allra längst ned.
 */
const listingUrl = (l: Listing) => `${appUrl}${listingPath(l.id)}`;

let vapidReady = false;
function ensureVapid() {
  if (vapidReady) return true;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:admin@example.com", pub, priv);
  vapidReady = true;
  return true;
}

/**
 * Utfallet av ett leveransförsök. Sändningarna kastar aldrig: ett fel hos Resend
 * eller en trasig push-prenumeration får inte avbryta pollningen, och felet ska gå
 * att spara på notisen så att den kan göras om.
 */
export interface DeliveryResult {
  /** Sant först när minst en mottagare faktiskt fick notisen. */
  ok: boolean;
  /** Varför det inte gick. null när det gick. */
  error: string | null;
}

const delivered: DeliveryResult = { ok: true, error: null };
const failed = (error: string): DeliveryResult => ({ ok: false, error: error.slice(0, 300) });

/**
 * Skickar ett mail via Resend och returnerar felet i stället för att kasta.
 * Klienten kastar vid nätverksfel, och ett sådant fel mitt i en pollning
 * markerade hela körningen som misslyckad.
 *
 * Utan `RESEND_API_KEY` loggas mailet bara, vilket är praktiskt lokalt.
 */
async function sendMail(opts: {
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
  preview: string;
}): Promise<DeliveryResult> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.log(`[mail:dev] Till ${opts.to} — ${opts.subject}\n${opts.preview}`);
    return failed("RESEND_API_KEY saknas");
  }
  try {
    const resend = new Resend(key);
    const { error } = await resend.emails.send({
      from: process.env.EMAIL_FROM ?? "Hitta Lyan <onboarding@resend.dev>",
      to: opts.to,
      replyTo: opts.replyTo,
      subject: opts.subject,
      html: opts.html,
    });
    if (error) {
      console.error("[mail] fel:", error);
      return failed(`${error.name}: ${error.message}`);
    }
    return delivered;
  } catch (err) {
    // Nätverksfel, timeout eller nere hos Resend.
    console.error("[mail] undantag:", (err as Error).message);
    return failed((err as Error).message);
  }
}

export function listingTitle(l: Listing) {
  return `${l.gatuadress}, ${l.stadsdel} (${l.kommun})`;
}

export function listingSummary(l: Listing, locale: Locale, perMonth: string) {
  return [formatRum(l.antalRum, locale), formatYta(l.yta), formatKr(l.hyra, locale) + perMonth, formatVaning(l.vaning, locale)].join(" · ");
}

// ---------- E-post ----------

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function renderEmailHtml(watch: Watch, listings: Listing[], locale: Locale) {
  const t = translatorFor(locale);
  const source = marketInfo(marketOf(watch.market)).name;
  const rows = listings
    .map(
      (l) => `
      <tr>
        <td style="padding:14px 16px;border-top:1px solid #e6eef2">
          <a href="${escapeHtml(listingUrl(l))}" style="font-weight:600;color:#0f766e;text-decoration:none;font-size:16px">${escapeHtml(listingTitle(l))}</a>
          <div style="color:#475569;font-size:14px;margin-top:4px">${escapeHtml(listingSummary(l, locale, t("email.perMonth")))}</div>
          <div style="color:#94a3b8;font-size:12px;margin-top:4px">${l.nyproduktion ? `${escapeHtml(t("email.newBuild"))} · ` : ""}${escapeHtml(l.koNamn ?? "")}${
            l.annonseradTill ? ` · ${escapeHtml(t("email.lastDay", { date: formatDate(l.annonseradTill, locale) }))}` : ""
          }</div>
          <div style="margin-top:10px"><a href="${escapeHtml(listingUrl(l))}" style="display:inline-block;background:#0f766e;color:#fff;text-decoration:none;font-size:13px;font-weight:600;padding:7px 14px;border-radius:8px">${escapeHtml(t("email.view"))}</a></div>
        </td>
      </tr>`,
    )
    .join("");

  // Förmedlingens egen annons, för den som vill gå dit direkt. Medvetet liten och
  // blek, och sist i mailet: knappen ovan till vår sida är vägen vi vill att man tar.
  const sourceLinks = listings
    .map(
      (l) =>
        `<a href="${escapeHtml(l.url)}" style="color:#cbd5e1;text-decoration:underline">${escapeHtml(listings.length === 1 ? source : l.gatuadress)}</a>`,
    )
    .join(" · ");

  const heading =
    listings.length === 1
      ? t("email.headingSingle", { name: watch.name })
      : t("email.headingMulti", { count: listings.length, name: watch.name });

  return `<!doctype html>
<html lang="${locale}"><body style="margin:0;background:#f4f8fa;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
  <div style="max-width:600px;margin:0 auto;padding:32px 16px">
    <div style="background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(15,23,42,.08)">
      <div style="padding:24px 16px 8px">
        <div style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#0f766e;font-weight:700">Hitta Lyan</div>
        <h1 style="margin:8px 0 4px;font-size:22px">${escapeHtml(heading)}</h1>
        <p style="margin:0;color:#475569;font-size:14px">${escapeHtml(t("email.lead"))}</p>
        <p style="margin:6px 0 0;color:#94a3b8;font-size:12px">${escapeHtml(t("email.source", { source }))}</p>
      </div>
      <table style="width:100%;border-collapse:collapse;margin-top:8px">${rows}</table>
      <div style="padding:16px;border-top:1px solid #e6eef2;font-size:12px;color:#94a3b8">
        ${escapeHtml(t("email.footer"))} <a href="${appUrl}" style="color:#0f766e">${appUrl.replace(/^https?:\/\//, "")}</a>.
        <a href="${appUrl}/bevakningar" style="color:#0f766e">${escapeHtml(t("email.manage"))}</a>
      </div>
    </div>
    <p style="margin:16px 0 0;text-align:center;font-size:11px;line-height:1.5;color:#cbd5e1">${escapeHtml(
      t(listings.length === 1 ? "email.sourceLinkSingle" : "email.sourceLinkMulti"),
    )} ${sourceLinks}</p>
  </div>
</body></html>`;
}

export async function sendWatchEmail(to: string, watch: Watch, listings: Listing[], rawLocale?: string | null): Promise<DeliveryResult> {
  const locale = localeOf(rawLocale);
  const t = translatorFor(locale);
  const subject =
    listings.length === 1
      ? t("email.subjectSingle", { title: listingTitle(listings[0]) })
      : t("email.subjectMulti", { count: listings.length, name: watch.name });
  return sendMail({
    to,
    subject,
    html: renderEmailHtml(watch, listings, locale),
    preview: listings.map((l) => `  - ${listingTitle(l)} ${listingUrl(l)}`).join("\n"),
  });
}

// ---------- Web Push ----------

export async function sendWatchPush(subs: PushSub[], watch: Watch, listings: Listing[], rawLocale?: string | null): Promise<DeliveryResult> {
  return deliverPush(subs, pushPayload({ market: watch.market, name: watch.name, tag: `watch-${watch.id}` }, listings, rawLocale));
}

/**
 * Notisens innehåll: rubrik, text, adress och tagg. Exporteras även för
 * reklamfilmens inspelning (scripts/promo/push-text.ts), som visar exakt den
 * text en riktig notis får.
 */
export function pushPayload(source: { market: string; name: string; tag: string }, listings: Listing[], rawLocale?: string | null) {
  const locale = localeOf(rawLocale);
  const t = translatorFor(locale);
  const first = listings[0];
  // Vilken kö annonsen gäller, så att notisen går att placera direkt.
  const queue = marketInfo(marketOf(source.market)).short;
  return JSON.stringify({
    title:
      listings.length === 1
        ? t("pushMsg.single", { address: `${first.gatuadress}, ${first.stadsdel}` })
        : t("pushMsg.multi", { count: listings.length, name: source.name }),
    body: `${queue} · ${listings.length === 1 ? listingSummary(first, locale, t("email.perMonth")) : listings.map((l) => l.gatuadress).slice(0, 4).join(", ")}`,
    url: listings.length === 1 ? listingUrl(first) : `${appUrl}/lagenheter`,
    tag: source.tag,
  });
}

async function deliverPush(subs: PushSub[], payload: string): Promise<DeliveryResult> {
  if (!ensureVapid()) return failed("VAPID-nycklar saknas");
  if (!subs.length) return failed("Inga push-prenumerationer");

  let anyOk = false;
  const errors: string[] = [];
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
          TTL: 60 * 60 * 6,
        });
        anyOk = true;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          // Prenumerationen är död (avinstallerad app, rensad webbläsare). Den städas
          // bort, och räknas inte som ett fel att försöka om.
          await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
        } else {
          console.error("[push] fel:", status, (err as Error).message);
          errors.push(`${status ?? "?"}: ${(err as Error).message}`);
        }
      }
    }),
  );
  if (anyOk) return delivered;
  return failed(errors.length ? errors.join(" · ") : "Inga giltiga push-prenumerationer");
}

// ---------- Kontaktformulär ----------

/** Adress som kontaktformuläret går till. */
export const CONTACT_EMAIL = process.env.CONTACT_EMAIL ?? "hittalyanse@gmail.com";

/**
 * Meddelande från kontaktformuläret. Avsändaren måste vara en verifierad
 * avsändaradress hos Resend, så användarens adress läggs som `replyTo`:
 * då går det att svara direkt i mailklienten.
 */
export async function sendContactEmail(opts: {
  name: string;
  email: string;
  subjectLabel: string;
  message: string;
  market: string;
  plan: string;
}): Promise<boolean> {
  const subject = `[Hitta Lyan] ${opts.subjectLabel} – ${opts.name}`;
  const rows: [string, string][] = [
    ["Namn", opts.name],
    ["E-post", opts.email],
    ["Ämne", opts.subjectLabel],
    ["Kö", opts.market],
    ["Plan", opts.plan],
  ];
  const html = `<!doctype html>
<html lang="sv"><body style="margin:0;background:#f4f8fa;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
  <div style="max-width:600px;margin:0 auto;padding:32px 16px">
    <div style="background:#fff;border-radius:16px;padding:24px;box-shadow:0 1px 3px rgba(15,23,42,.08)">
      <h1 style="margin:0 0 16px;font-size:19px">${escapeHtml(opts.subjectLabel)}</h1>
      <table style="width:100%;border-collapse:collapse;font-size:14px">
        ${rows
          .map(
            ([k, v]) =>
              `<tr><td style="padding:4px 12px 4px 0;color:#64748b;white-space:nowrap">${escapeHtml(k)}</td><td style="padding:4px 0">${escapeHtml(v)}</td></tr>`,
          )
          .join("")}
      </table>
      <div style="margin-top:16px;padding-top:16px;border-top:1px solid #e6eef2;white-space:pre-wrap;font-size:15px;line-height:1.5">${escapeHtml(opts.message)}</div>
    </div>
  </div>
</body></html>`;

  // Lokalt utan nyckel räknas det som skickat, annars går formuläret aldrig att prova.
  if (!process.env.RESEND_API_KEY) {
    console.log(`[mail:dev] Kontakt till ${CONTACT_EMAIL} — ${subject}\n${opts.message}`);
    return true;
  }
  const res = await sendMail({ to: CONTACT_EMAIL, replyTo: opts.email, subject, html, preview: opts.message });
  return res.ok;
}

// ---------- Driftlarm ----------

/**
 * Vart larm om pollningen går. Standard är kontaktadressen: tills en domän är
 * verifierad hos Resend är det den enda adress som går att skicka till över huvud
 * taget, och det är ändå den som läses.
 */
export const ALERT_EMAIL = process.env.ALERT_EMAIL ?? CONTACT_EMAIL;

/** Enkelt mail till den som sköter tjänsten: rubrik, rader och en länk. */
function ownerHtml(subject: string, lines: string[], link?: { href: string; label: string }) {
  return `<!doctype html>
<html lang="sv"><body style="margin:0;background:#f4f8fa;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
  <div style="max-width:600px;margin:0 auto;padding:32px 16px">
    <div style="background:#fff;border-radius:16px;padding:24px;box-shadow:0 1px 3px rgba(15,23,42,.08)">
      <h1 style="margin:0 0 16px;font-size:19px">${escapeHtml(subject)}</h1>
      ${lines.map((l) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.5">${escapeHtml(l)}</p>`).join("")}
      ${link ? `<p style="margin:16px 0 0"><a href="${escapeHtml(link.href)}" style="color:#157e6c;font-weight:600">${escapeHtml(link.label)}</a></p>` : ""}
    </div>
  </div>
</body></html>`;
}

/**
 * Ett driftlarm till den som sköter tjänsten. Svenska och ljust läge rakt av: det
 * här läses av en person, inte av användarna.
 */
export async function sendOpsAlert(opts: { subject: string; lines: string[]; link?: string }): Promise<DeliveryResult> {
  const html = ownerHtml(opts.subject, opts.lines, opts.link ? { href: opts.link, label: "Öppna adminportalen" } : undefined);
  return sendMail({ to: ALERT_EMAIL, subject: `[Hitta Lyan] ${opts.subject}`, html, preview: opts.lines.join("\n") });
}

// ---------- Händelser för ägaren ----------

/**
 * Ett kort mail till kontaktadressen när något händer som ägaren vill känna till:
 * ett nytt konto eller ett köp. Det är inget larm, så det går inte till
 * `ALERT_EMAIL`.
 *
 * Kastar aldrig och returnerar ingenting att agera på. Ett mail som inte går fram
 * får aldrig stoppa en registrering eller få Stripe att skicka om en betalning.
 */
export async function sendOwnerNotice(subject: string, lines: string[]): Promise<void> {
  const send = async () => {
    try {
      const html = ownerHtml(subject, lines, { href: `${appUrl}/admin`, label: "Öppna adminportalen" });
      await sendMail({ to: CONTACT_EMAIL, subject: `[Hitta Lyan] ${subject}`, html, preview: lines.join("\n") });
    } catch (err) {
      console.error("[mail] ägarmail:", (err as Error).message);
    }
  };
  // Skickas efter svaret, så att den som registrerar sig inte väntar på Resend.
  // Utanför en request finns inget "efter", och då skickas det direkt.
  try {
    after(send);
  } catch {
    await send();
  }
}

/**
 * Ett mail till kontaktadressen med egen HTML, för det som inte ryms i
 * `ownerHtml()`: förhandsvisningen av dagens Instagraminlägg har bild och knapp.
 */
export async function sendOwnerMail(subject: string, html: string, preview: string): Promise<DeliveryResult> {
  return sendMail({ to: CONTACT_EMAIL, subject: `[Hitta Lyan] ${subject}`, html, preview });
}

// ---------- Engångskoder (glömt lösenord, byte av e-post) ----------

export type OtpType = "sign-in" | "email-verification" | "forget-password" | "change-email";

/** Mail med en 6-siffrig kod. Koden visas stor och tydlig, aldrig som länk. */
export async function sendOtpEmail(to: string, otp: string, type: OtpType, rawLocale?: string | null): Promise<boolean> {
  const locale = localeOf(rawLocale);
  const t = translatorFor(locale);
  const kind = type === "change-email" ? "changeEmail" : type === "forget-password" ? "reset" : "verify";
  const subject = t(`otp.${kind}.subject`);

  const html = `<!doctype html>
<html lang="${locale}"><body style="margin:0;background:#f4f8fa;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
  <div style="max-width:520px;margin:0 auto;padding:32px 16px">
    <div style="background:#fff;border-radius:16px;padding:28px 24px;box-shadow:0 1px 3px rgba(15,23,42,.08)">
      <div style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#0f766e;font-weight:700">Hitta Lyan</div>
      <h1 style="margin:10px 0 6px;font-size:21px">${escapeHtml(t(`otp.${kind}.heading`))}</h1>
      <p style="margin:0 0 20px;color:#475569;font-size:14px">${escapeHtml(t(`otp.${kind}.lead`))}</p>
      <div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:12px;padding:18px;text-align:center">
        <div style="font-size:34px;font-weight:700;letter-spacing:.32em;color:#0f766e;font-family:ui-monospace,SFMono-Regular,Menlo,monospace">${escapeHtml(otp)}</div>
      </div>
      <p style="margin:18px 0 0;color:#64748b;font-size:13px">${escapeHtml(t("otp.expires"))}</p>
      <p style="margin:8px 0 0;color:#94a3b8;font-size:12px">${escapeHtml(t(`otp.${kind}.ignore`))}</p>
    </div>
  </div>
</body></html>`;

  const res = await sendMail({ to, subject, html, preview: `Kod (${type}): ${otp}` });
  return res.ok;
}
