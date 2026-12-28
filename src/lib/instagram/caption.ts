import type { Listing } from "@/generated/prisma/client";
import { formatDate, formatKr, formatList, formatNumber } from "@/lib/format";
import { MARKETS, isMarket, marketInfo } from "@/lib/markets";
import { TRIAL_DAYS } from "@/lib/plan";
import { REGION_NAME, type Region } from "./areas";

/** Instagram tillåter högst fem hashtaggar per inlägg sedan december 2025. */
const MAX_TAGS = 5;

/** "Täby park" → "täbypark". Åäö får stå kvar; mellanslag och streck får inte. */
const tag = (s: string) => `#${s.toLocaleLowerCase("sv").replace(/[^\p{L}\p{N}]/gu, "")}`;

/** Var lägenheten ligger, utan att säga samma sak två gånger. */
export function placeOf(l: Pick<Listing, "stadsdel" | "kommun">): string {
  const district = l.stadsdel.trim();
  const same = district.toLocaleLowerCase("sv");
  // HomeQ skriver "Stockholm" som ort i hela länet: "Stockholm, Tyresö" säger inget.
  if (!district || same === l.kommun.toLocaleLowerCase("sv") || same === "stockholm") return l.kommun;
  return `${district}, ${l.kommun}`;
}

/** Rubriken: "1,5 rok i Täby park, Täby". */
export function headlineOf(l: Listing): string {
  const rooms = l.antalRum != null ? `${formatNumber(l.antalRum)} rok` : "Lägenhet";
  return `${rooms} i ${placeOf(l)}`;
}

function hashtags(l: Listing, region: Region): string[] {
  const tags = ["#hyresrätt", "#lediglägenhet", tag(l.kommun)];
  // I storstäderna säger stadsdelen mer än kommunen, som redan är regionens namn.
  const regionTag = tag(REGION_NAME[region]);
  if (tags.includes(regionTag) && l.stadsdel.trim()) tags.push(tag(l.stadsdel));
  else tags.push(regionTag);
  tags.push("#hittalyan");
  return [...new Set(tags)].slice(0, MAX_TAGS);
}

/**
 * Inläggets text. Fakta först, sedan hur man söker, sedan vad Hitta Lyan gör.
 * Länkar i Instagramtexter går inte att klicka på, därav "länk i bio".
 *
 * Bildkällan står med: bilderna är förmedlingens och hyresvärdens, inte våra.
 */
export function captionOf(l: Listing, region: Region): string {
  const market = isMarket(l.market) ? marketInfo(l.market) : null;
  const facts = [
    l.yta != null ? `${l.yta} m²` : null,
    l.hyra != null ? `${formatKr(l.hyra)}/mån` : null,
    l.vaning != null && market?.hasFloor ? (l.vaning === 0 ? "bottenvåning" : `våning ${l.vaning}`) : null,
    l.balkong ? "balkong" : null,
    l.hiss ? "hiss" : null,
    l.nyproduktion ? "nyproduktion" : null,
  ].filter(Boolean);

  const howToApply = !market
    ? null
    : market.hasDeadline && l.annonseradTill
      ? `Sök senast ${formatDate(l.annonseradTill)} hos ${market.name}. ${
          // Bostadssnabben och Bostad Direkt förmedlas utan kötid.
          l.bostadssnabben ? "Den förmedlas utan kötid." : "Lägenheten går till den som stått längst i kön."
        }`
      : `Sök via ${market.name}. Där har varje hyresvärd sin egen kö och sina egna krav.`;

  const queues = formatList(MARKETS.map((m) => marketInfo(m).short));
  const trial = TRIAL_DAYS > 0 ? ` Prova Pro gratis i ${TRIAL_DAYS} dagar.` : "";

  return [
    `🏡 ${headlineOf(l)}`,
    facts.join(" · "),
    l.hyresvard ? `Hyresvärd: ${l.hyresvard}` : null,
    "",
    howToApply,
    "",
    // Länkar i texten går inte att klicka på. Länken i profilen leder till
    // hittalyan.se/instagram, där lägenheten ligger överst.
    "👉 Se lägenheten på hittalyan.se – länken finns i vår bio.",
    "",
    `Hitta Lyan bevakar ${MARKETS.length} bostadsköer – ${queues} – och säger till direkt när en lägenhet som passar dig dyker upp.${trial}`,
    "",
    market ? `Bilder: annonsen hos ${market.name}.` : null,
    "",
    hashtags(l, region).join(" "),
  ]
    .filter((line) => line !== null)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
