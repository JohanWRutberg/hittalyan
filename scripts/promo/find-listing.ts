/**
 * Letar efter en lägenhet att visa i reklamfilmen (scen 5–8): en vanlig
 * hyresrätt i Stockholms innerstad eller en närliggande kranskommun, med bilder,
 * där demokontot har god chans.
 * Läser den lokala databasen, så kör en hämtning först:
 *
 *   RESEND_API_KEY= VAPID_PRIVATE_KEY= npm run poll
 *   npx tsx scripts/promo/find-listing.ts
 *
 * Skriver alla aktiva annonser där med bilder, bästa chans först, och
 * markerar dem som duger med "✓". Avslutas med kod 0 om någon duger, annars 2.
 *
 * Chansen räknas med sajtens egna funktioner och demokontots kötid, så det som
 * står här är det filmen kommer att visa. Korttid, student, ungdom och senior
 * räknas inte: filmen ska visa en lägenhet vem som helst i kön kan söka.
 */
import "dotenv/config";
import { config } from "dotenv";
import { join } from "node:path";
import { prisma } from "../../src/lib/prisma";
import { aheadIsMinimum, applicantsAhead, chanceFor, chanceFromApplicants, queueYears, withFreshQueueDates } from "../../src/lib/chance";

config({ path: join(__dirname, "..", "..", ".env.promo"), quiet: true });

/** Stadsdelarna i Stockholms innerstad, som Bostadsförmedlingen stavar dem. */
const INNER_CITY = [
  "Södermalm", "Vasastan", "Kungsholmen", "Östermalm", "Norrmalm", "Gamla stan",
  "Stadshagen", "Fredhäll", "Kristineberg", "Marieberg", "Lilla Essingen", "Stora Essingen",
  "Ladugårdsgärdet", "Hjorthagen", "Reimersholme", "Långholmen", "Djurgården",
  "Södra Hammarbyhamnen", "Hammarby sjöstad",
];

/** Kranskommunerna närmast stan, där hela kommunen räknas. */
const NEAR_MUNICIPALITIES = ["Solna", "Sundbyberg", "Lidingö", "Danderyd", "Nacka", "Sollentuna", "Täby"];

/** Det filmen behöver av en annons för att den ska vara värd att spela in om. */
const MIN_IMAGES = 2;
const ROOMS = { min: 1.5, max: 3 };
const GOOD = new Set(["excellent", "great", "good"]);

async function main() {
  const email = process.env.PROMO_DEMO_EMAIL;
  if (!email) throw new Error("PROMO_DEMO_EMAIL saknas i .env.promo");
  const demo = await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } });
  const queue = await prisma.userQueue.findUniqueOrThrow({
    where: { userId_market: { userId: demo.id, market: "stockholm" } },
  });

  const listings = await prisma.listing.findMany({
    where: {
      market: "stockholm",
      active: true,
      OR: [{ kommun: "Stockholm", stadsdel: { in: INNER_CITY } }, { kommun: { in: NEAR_MUNICIPALITIES } }],
    },
    orderBy: { firstSeenAt: "desc" },
  });

  const rows = listings
    .filter((l) => l.images.length > 0)
    .map((raw) => {
      const l = withFreshQueueDates(raw);
      const byApplicants = l.queueDates.length > 0;
      const chance = byApplicants
        ? chanceFromApplicants(l.queueDates, queue.registeredAt)
        : chanceFor(queueYears(queue.registeredAt), l.kotidQ1, l.kotidQ3);
      const ahead = applicantsAhead(l.queueDates, queue.registeredAt);
      const special = [l.korttid && "korttid", l.student && "student", l.ungdom && "ungdom", l.senior && "senior"].filter(Boolean);
      const ok = special.length === 0
        && l.images.length >= MIN_IMAGES
        && (l.antalRum ?? 0) >= ROOMS.min && (l.antalRum ?? 0) <= ROOMS.max
        && GOOD.has(chance.level);
      return { l, chance, ahead, byApplicants, special, ok };
    })
    .sort((a, b) => Number(b.ok) - Number(a.ok) || b.chance.rank - a.chance.rank);

  console.log(`Demokontots kötid: sedan ${queue.registeredAt.toISOString().slice(0, 10)}. ${rows.length} annonser med bilder i innerstaden och ${NEAR_MUNICIPALITIES.join(", ")}.\n`);
  for (const { l, chance, ahead, byApplicants, special, ok } of rows) {
    const before = byApplicants ? `${aheadIsMinimum(ahead, l.queueDates) ? "minst " : ""}${ahead} före` : `kötid ${l.kotidQ1}–${l.kotidQ3} år`;
    console.log([
      ok ? "✓" : " ",
      l.id,
      `${l.gatuadress}, ${l.stadsdel}${l.kommun === "Stockholm" ? "" : ` (${l.kommun})`}`,
      `${l.antalRum} rok, ${l.yta} m², ${l.hyra} kr`,
      l.balkong ? "balkong" : "",
      `${l.images.length} bilder`,
      `${chance.level} (${before})`,
      special.join(", "),
      `sista dag ${l.annonseradTill?.toISOString().slice(0, 10) ?? "–"}`,
    ].filter(Boolean).join(" · "));
  }
  return rows.some((r) => r.ok);
}

main().then(
  (found) => process.exit(found ? 0 : 2),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
