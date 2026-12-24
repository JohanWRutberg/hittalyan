import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { OpenQueueButton } from "@/components/open-queue-button";
import { Snowfall } from "@/components/snowfall";
import { CITIES, CITY_SLUGS, cityPath, getCity, isCity } from "@/lib/cities";
import { formatKr, formatList, formatNumber, formatRum, formatYta } from "@/lib/format";
import { listingPath } from "@/lib/listing-page";
import { marketInfo } from "@/lib/markets";
import { publicMetadata } from "@/lib/seo";
import { getSession } from "@/lib/session";
import type { Locale } from "@/i18n/config";

/**
 * Lediga hyresrätter i en stad, från alla källor vi bevakar. Dit man kommer från
 * Google (se lib/cities.ts). Sidan är med flit lätt: vanliga rader i stället för
 * listans kort, ingen karta och ingen förhämtning, eftersom robotar öppnar den ofta.
 */
export async function generateMetadata({ params }: PageProps<"/hyresratter/[stad]">): Promise<Metadata> {
  const { stad } = await params;
  if (!isCity(stad)) notFound();
  const [t, locale, data] = await Promise.all([getTranslations("city"), getLocale() as Promise<Locale>, getCity(stad)]);
  const city = t(`names.${stad}`);
  return publicMetadata({
    title: t("metaTitle", { city }),
    description: t("metaDescription", { city, count: formatNumber(data.total, locale), sources: sourcesOf(stad, locale) }),
    path: cityPath(stad),
  });
}

/** Stadens förmedling och HomeQ, som är de två källor som har annonser där. */
const sourcesOf = (city: keyof typeof CITIES, locale: Locale) =>
  formatList([marketInfo(CITIES[city].market).name, marketInfo("homeq").name], locale);

export default async function CityPage({ params }: PageProps<"/hyresratter/[stad]">) {
  const { stad } = await params;
  if (!isCity(stad)) notFound();
  const [t, locale, session, data] = await Promise.all([
    getTranslations("city"),
    getLocale() as Promise<Locale>,
    getSession(),
    getCity(stad),
  ]);
  const { market } = CITIES[stad];
  const city = t(`names.${stad}`);
  const agency = marketInfo(market).name;

  return (
    <>
      <div className="space-y-10">
        <header className="max-w-3xl space-y-4">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{t("title", { city })}</h1>
          <p className="text-muted">
            {t("intro", { city, count: data.total, formatted: formatNumber(data.total, locale), sources: sourcesOf(stad, locale) })}
          </p>
          <div className="flex flex-wrap gap-3">
            {session ? (
              <Link href="/lagenheter" className="btn-primary">
                {t("toList")} <ArrowRight className="size-4" />
              </Link>
            ) : (
              <>
                <Link href="/register" className="btn-primary">
                  {t("cta", { city })}
                </Link>
                <OpenQueueButton market={market} label={t("openQueue", { agency })} />
              </>
            )}
          </div>
        </header>

        {data.rents.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xl font-semibold">{t("rentTitle", { city })}</h2>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {data.rents.map((r) => (
                <div key={r.rooms} className="card p-4">
                  <dt className="text-sm text-muted">{t("rooms", { rooms: r.rooms })}</dt>
                  <dd className="mt-1 text-lg font-semibold">{t("perMonth", { rent: formatKr(r.median, locale) })}</dd>
                  <dd className="text-xs text-muted">{t("basedOn", { count: r.count })}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-muted">{t("rentNote")}</p>
          </section>
        )}

        <section className="space-y-3">
          <h2 className="text-xl font-semibold">{t("latestTitle", { city })}</h2>
          {data.latest.length === 0 ? (
            <p className="text-muted">{t("empty", { city })}</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {data.latest.map((l) => (
                <li key={l.id}>
                  <Link
                    href={listingPath(l.id)}
                    prefetch={false}
                    className="flex h-full items-center gap-4 rounded-xl border border-line bg-surface p-3 transition hover:bg-subtle"
                  >
                    {l.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- förmedlingens omslagsbild, se "Bilder" i CLAUDE.md
                      <img src={l.image} alt="" loading="lazy" className="size-20 shrink-0 rounded-lg bg-subtle object-cover" />
                    ) : (
                      <span className="size-20 shrink-0 rounded-lg bg-subtle" />
                    )}
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{l.gatuadress}</span>
                      {l.stadsdel && <span className="block truncate text-sm text-muted">{l.stadsdel}</span>}
                      <span className="block text-sm">
                        {[l.antalRum != null && formatRum(l.antalRum, locale), l.yta != null && formatYta(l.yta), l.hyra != null && formatKr(l.hyra, locale)]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      <span className="block truncate text-xs text-muted">{marketInfo(l.market as typeof market).name}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted">{t("delayNote")}</p>
        </section>

        {data.areas.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xl font-semibold">{t("areasTitle", { city })}</h2>
            <ul className="flex flex-wrap gap-2">
              {data.areas.map((a) => (
                <li key={a.name} className="chip">
                  {a.name} · {a.count}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="max-w-3xl space-y-3">
          <h2 className="text-xl font-semibold">{t("howTitle", { city })}</h2>
          <p className="text-muted">{t("howQueue", { agency })}</p>
          <p className="text-muted">{t("howHomeq", { city })}</p>
          <p className="text-muted">{t("howWatch", { city })}</p>
        </section>

        <nav aria-labelledby="other-cities" className="space-y-3">
          <h2 id="other-cities" className="text-xl font-semibold">{t("otherTitle")}</h2>
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            {CITY_SLUGS.filter((c) => c !== stad).map((c) => (
              <li key={c}>
                <Link href={cityPath(c)} prefetch={false} className="font-medium text-accent hover:underline">
                  {t("title", { city: t(`names.${c}`) })}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <Snowfall />
    </>
  );
}
