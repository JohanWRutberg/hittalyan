import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { MARKETS, marketInfo } from "@/lib/markets";
import { CITY_SLUGS, cityPath } from "@/lib/cities";
import { getSession } from "@/lib/session";
import { INSTAGRAM_PROFILE_URL } from "@/lib/instagram/profile";
import { CookieSettingsButton } from "@/components/cookie-consent";
import { InstagramIcon } from "@/components/instagram-icon";

/** Sidfot med navigering, förmedlingarna vi bevakar och det juridiska. */
export async function SiteFooter() {
  const t = await getTranslations("footer");
  const tn = await getTranslations("nav");
  const tc = await getTranslations("city");
  const session = await getSession();
  const year = new Date().getFullYear();

  return (
    <footer className="mt-16 border-t border-line bg-surface">
      <div className="mx-auto grid w-full max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-5">
        <div className="md:col-span-2">
          <p className="font-bold tracking-tight">Hitta Lyan</p>
          <p className="mt-2 max-w-sm text-sm text-muted">{t("tagline")}</p>
          <a
            href={INSTAGRAM_PROFILE_URL}
            target="_blank"
            rel="noreferrer"
            className="group mt-4 inline-flex items-center gap-2.5 text-sm font-medium hover:text-accent"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent transition group-hover:scale-105">
              <InstagramIcon className="size-5" />
            </span>
            {t("instagram")}
          </a>
        </div>

        {/* Etiketten tas från rubriken. Två <nav> utan namn går inte att skilja åt
            för en skärmläsare, och axe flaggar det. */}
        <nav aria-labelledby="footer-service">
          <h2 id="footer-service" className="text-xs font-semibold uppercase tracking-wide text-muted">{t("service")}</h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li>
              <Link href="/lagenheter" className="hover:text-accent">{tn("listings")}</Link>
            </li>
            <li>
              <Link href="/pro" className="hover:text-accent">{tn("pro")}</Link>
            </li>
            {/* Kontaktformuläret kräver inloggning, så utloggade skickas till inloggningen. */}
            <li>
              <Link href={session ? "/kontakt" : "/login"} className="hover:text-accent">{t("contact")}</Link>
            </li>
          </ul>
        </nav>

        {/* Vägen dit för sökmotorerna. Ingen förhämtning: sidfoten finns på varje sida. */}
        <nav aria-labelledby="footer-cities">
          <h2 id="footer-cities" className="text-xs font-semibold uppercase tracking-wide text-muted">{tc("footer")}</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {CITY_SLUGS.map((c) => (
              <li key={c}>
                <Link href={cityPath(c)} prefetch={false} className="hover:text-accent">{tc(`names.${c}`)}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-labelledby="footer-about">
          <h2 id="footer-about" className="text-xs font-semibold uppercase tracking-wide text-muted">{t("about")}</h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li>
              <Link href="/om-oss" className="hover:text-accent">{t("aboutUs")}</Link>
            </li>
            <li>
              <Link href="/ansvarsfriskrivning" className="hover:text-accent">{t("disclaimer")}</Link>
            </li>
            <li>
              <CookieSettingsButton label={t("cookieSettings")} />
            </li>
          </ul>
        </nav>
      </div>

      <div className="border-t border-line">
        <div className="mx-auto w-full max-w-7xl space-y-2 px-4 py-6 text-xs text-muted sm:px-6">
          <p>{t("sources", { list: MARKETS.map((m) => marketInfo(m).name).join(" · ") })}</p>
          <p>
            © {year} Hitta Lyan. {t("independent")}
          </p>
        </div>
      </div>
    </footer>
  );
}
