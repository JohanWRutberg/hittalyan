/**
 * Den schemalagda pollningen, körd direkt på GitHubs maskin (poll.yml) i stället för
 * som ett anrop till Vercel. Samma kod, samma databas och samma notiser – men
 * CPU-tiden räknas inte mot Vercels gratisnivå, där pollningen var en av de största
 * posterna.
 *
 * Skillnaden mot `npm run poll`: varje kös egen takt gäller, och spärren mot
 * massavaktivering godkänns aldrig av sig själv.
 *
 * **Repot är publikt, och därmed loggen.** Ett felmeddelande från Resend kan bära en
 * mailadress och ett från Prisma databasens adress. Därför tystas allt som koden
 * skriver, och bara det som står här nedan – antal och koder – hamnar i loggen.
 * Orsaken till ett fel hos en källa står i adminportalen.
 *
 * Slutar med `klart=true` i GITHUB_OUTPUT när alla köer är omhändertagna. Saknas den
 * anropar workflowet Vercel som förut; det som redan hämtats hoppas då över, eftersom
 * kön inte står på tur.
 */
import { appendFileSync } from "node:fs";

const REQUIRED = [
  "DATABASE_URL",
  "NEXT_PUBLIC_APP_URL",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
  "VAPID_PRIVATE_KEY",
  "VAPID_SUBJECT",
];

const print = console.log.bind(console);
const setOutput = (line: string) => {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`);
};
/** Bara felets sort, aldrig dess text. */
const kindOf = (err: unknown) => (err as { code?: string }).code ?? (err as Error)?.name ?? "okänt";

async function main(): Promise<boolean> {
  // En hemlighet som inte finns blir en tom sträng i workflowet, och den hade slagit
  // ut standardvärdena i koden (`??` släpper igenom ""), t.ex. adressen för larm.
  for (const [key, value] of Object.entries(process.env)) if (value === "") delete process.env[key];

  // Hellre ingen körning än en utan mail eller push: notiserna hade räknats som
  // misslyckade, och försöken tar slut.
  const missing = REQUIRED.filter((key) => !process.env[key]);
  if (missing.length) {
    print(`::warning::Hemligheter saknas i GitHub: ${missing.join(", ")}`);
    return false;
  }

  // Laddas först nu: modulerna läser miljön när de laddas.
  const { AllMarketsFailed, runPoll } = await import("../src/lib/poll");
  const { MARKETS } = await import("../src/lib/markets");
  const { instagramNeedsTick } = await import("../src/lib/instagram/posts");

  let chainOk = true;
  for (const market of MARKETS) {
    try {
      const r = await runPoll({ market });
      if (r.notDue.length) print(`${market}: inte på tur`);
      else
        print(
          `${market}: ${r.total} annonser, ${r.newCount} nya, ${r.updated} uppdaterade, ` +
            `${r.deactivated} avaktiverade, ${r.notified} notiser, ${r.notifyFailed} ej levererade`,
        );
    } catch (err) {
      if (err instanceof AllMarketsFailed && err.recorded) {
        // Källan krånglar. Felet är bokfört, och appen larmar själv (poll-health.ts).
        print(`::warning::${market}: källan krånglade, orsaken står i adminportalen`);
      } else {
        print(`::warning::${market}: kedjan är trasig (${kindOf(err)})`);
        chainOk = false;
      }
    }
  }

  // Instagram körs kvar på Vercel, men väcks bara när det finns något att göra.
  // Går frågan inte att besvara anropas den hellre en gång för mycket.
  const instagram = await instagramNeedsTick().catch(() => true);
  setOutput(`instagram=${instagram}`);
  print(`instagram: ${instagram ? "något att göra" : "inget att göra"}`);
  return chainOk;
}

console.log = console.info = console.warn = console.error = () => {};
main()
  .catch((err) => {
    print(`::warning::Körningen avbröts (${kindOf(err)})`);
    return false;
  })
  .then((ok) => {
    if (ok) setOutput("klart=true");
    process.exit(ok ? 0 : 1);
  });
