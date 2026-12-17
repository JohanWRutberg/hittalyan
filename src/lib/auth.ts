import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { admin, emailOTP } from "better-auth/plugins";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { TRIAL_DAYS } from "@/lib/plan";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale } from "@/i18n/config";
import { DEFAULT_MARKET, MARKET_COOKIE, isMarket, marketInfo } from "@/lib/markets";
import { sendOtpEmail, sendOwnerNotice } from "@/lib/notify";
import { formatDate } from "@/lib/format";

/** E-postadresser (kommaseparerade i ADMIN_EMAILS) som automatiskt blir admin. */
export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Adresser som får logga in, utöver BETTER_AUTH_URL (som Better Auth alltid litar på).
 * Vercels egen adress finns med eftersom hittalyan.se kan vara blockerad av
 * företagsfilter, och sajten då fortfarande ska gå att använda. VERCEL_URL täcker
 * dessutom preview-deployer, som annars får en ny adress vid varje bygge.
 * Fler kan läggas till via TRUSTED_ORIGINS (kommaseparerat), utan kodändring.
 */
function trustedOrigins(): string[] {
  const extra = (process.env.TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const vercel = process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : [];
  return ["https://hittalyan.vercel.app", ...vercel, ...extra];
}

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL,
  trustedOrigins: trustedOrigins(),
  secret: process.env.BETTER_AUTH_SECRET,
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
  },
  user: {
    changeEmail: { enabled: true },
    additionalFields: {
      // Vilken bostadsförmedling kontot tillhör. Väljs i registreringsformuläret
      // och byts under Konto. Inget defaultValue här: Prisma-schemat har
      // @default("stockholm") och cookie-fallbacken nedan ska få gälla.
      market: {
        type: "string",
        required: false,
        input: true,
      },
      // Språk för gränssnitt, mail och push. Inget defaultValue här: då hade fältet
      // alltid varit ifyllt och cookie-fallbacken nedan aldrig använts. Prisma-schemat
      // har @default("sv").
      locale: {
        type: "string",
        required: false,
        input: true,
      },
      // Provperioden. Sätts av hooken nedan, och måste stå här för att alls skrivas:
      // Better Auth sparar bara fält som finns i dess eget schema och kastar resten
      // tyst. Utan dem fick inget konto någonsin sin provperiod. `input: false`, så
      // att ingen kan ge sig själv Pro genom att skicka med fälten vid registrering
      // eller via update-user. Inga defaultValue: Prisma-schemat har sina egna.
      plan: { type: "string", required: false, input: false },
      planSource: { type: "string", required: false, input: false },
      planExpiresAt: { type: "date", required: false, input: false },
    },
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const isAdmin = adminEmails().includes(user.email.toLowerCase());
          // Nya konton får språket de registrerade sig på: fältet från formuläret,
          // annars språkcookien, annars svenska.
          const passed = (user as { locale?: string }).locale;
          let locale = isLocale(passed) ? passed : DEFAULT_LOCALE;
          // Kön kontot tillhör: fältet från formuläret, annars den kö besökaren
          // tittat på som utloggad, annars Stockholm.
          const passedMarket = (user as { market?: string }).market;
          let market = isMarket(passedMarket) ? passedMarket : DEFAULT_MARKET;
          if (!isLocale(passed) || !isMarket(passedMarket)) {
            try {
              const jar = await cookies();
              const fromCookie = jar.get(LOCALE_COOKIE)?.value;
              if (!isLocale(passed) && isLocale(fromCookie)) locale = fromCookie;
              const marketCookie = jar.get(MARKET_COOKIE)?.value;
              if (!isMarket(passedMarket) && isMarket(marketCookie)) market = marketCookie;
            } catch {
              /* utanför request-kontext: behåll standardvärdena */
            }
          }
          // Ny användare får Pro som provperiod (TRIAL_DAYS, 0 stänger av)
          const trial =
            TRIAL_DAYS > 0
              ? { plan: "pro", planSource: "trial", planExpiresAt: new Date(Date.now() + TRIAL_DAYS * 86_400_000) }
              : {};
          return { data: { ...user, locale, market, role: isAdmin ? "admin" : "user", ...trial } };
        },
        // Ett mail till ägaren om varje nytt konto (kontaktadressen).
        after: async (user) => {
          const market = isMarket(user.market) ? marketInfo(user.market).name : "–";
          const trialEnds = user.planExpiresAt instanceof Date ? user.planExpiresAt : null;
          const total = await prisma.user.count().catch(() => null);
          await sendOwnerNotice(`Nytt konto: ${user.email}`, [
            `${user.name || "Utan namn"} (${user.email}) har skapat ett konto.`,
            `Kö: ${market} · Språk: ${typeof user.locale === "string" ? user.locale : "–"}`,
            trialEnds ? `Provperiod med Pro till ${formatDate(trialEnds)}.` : "Ingen provperiod.",
            ...(total ? [`Det är konto nummer ${total}.`] : []),
          ]);
        },
      },
    },
  },
  session: {
    cookieCache: { enabled: true, maxAge: 5 * 60 },
  },
  plugins: [
    // 6-siffriga koder för glömt lösenord och byte av e-postadress.
    // Vid byte skickas koden till den NYA adressen, så den måste bevisas ägd.
    emailOTP({
      otpLength: 6,
      expiresIn: 10 * 60,
      allowedAttempts: 5,
      storeOTP: "hashed",
      // Koden går till den nya adressen, som därmed bevisas ägd. Den gamla adressen
      // behöver inte bekräfta, eftersom bytet redan kräver en inloggad session.
      changeEmail: { enabled: true, verifyCurrentEmail: false },
      async sendVerificationOTP({ email, otp, type }) {
        let locale = DEFAULT_LOCALE;
        try {
          const c = (await cookies()).get(LOCALE_COOKIE)?.value;
          if (isLocale(c)) locale = c;
        } catch {
          /* utanför request-kontext */
        }
        await sendOtpEmail(email, otp, type, locale);
      },
    }),
    admin({ defaultRole: "user" }),
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;
