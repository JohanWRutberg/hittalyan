import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ArrowUpRight, Building2, DoorOpen, Lock, Sparkles, TriangleAlert } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import type { Listing } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { getCurrentUser, getQueueDate } from "@/lib/market-context";
import { hasPro } from "@/lib/plan";
import { marketInfo, marketOf } from "@/lib/markets";
import { needsLiveRefresh, queueYears, withFreshQueueDates } from "@/lib/chance";
import { formatDate, formatKr, formatNumber, formatRum, formatVaning, formatYta, hoursAgo, isRecent } from "@/lib/format";
import { listingPath, PUBLIC_DELAY_HOURS } from "@/lib/listing-page";
import type { Locale } from "@/i18n/config";
import { getPublicListing } from "@/lib/public-cache";
import { publicMetadata } from "@/lib/seo";
import { HoveredListingProvider } from "@/components/hovered-listing";
import { ListingImages } from "@/components/listing-images";
import { ListingsMap, type MapPoint } from "@/components/listings-map";
import { LiveChance } from "@/components/live-chance";
import { FavoriteButton } from "@/components/favorite-button";
import { BackToList } from "@/components/back-to-list";
import { InstagramPropose } from "@/components/admin-client";
import { eligibleCandidate, reviewPath } from "@/lib/instagram/posts";

/**
 * En enskild annons hos oss. Hit leder mail och push, så att den som klickar
 * landar på hittalyan.se i stället för direkt hos förmedlingen – förmedlingens
 * annons är en knapp härifrån.
 *
 * Utloggade får samma fördröjning som i listan: en annons yngre än
 * PUBLIC_DELAY_HOURS visas inte, inte ens adressen, utan ersätts av en
 * inloggningsruta som leder tillbaka hit. Annars hade sidan varit en väg runt
 * strypningen av det utloggade läget.
 */

/** Id:t ur adressen. Avkodas för säkerhets skull, och tål ett redan avkodat id. */
function idOf(raw: string) {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * Samma rad i metadata och sida, hämtad en gång. Inloggade får den alltid färsk ur
 * databasen, utloggade ett sparat svar (public-cache.ts).
 */
const getListing = cache(async (id: string) =>
  (await getSession()) ? prisma.listing.findUnique({ where: { id } }) : getPublicListing(id),
);

/** Får besökaren se annonsen? Utloggade bara när fördröjningen passerat. */
function isLocked(listing: Listing, loggedIn: boolean) {
  return !loggedIn && listing.firstSeenAt > hoursAgo(PUBLIC_DELAY_HOURS);
}

export async function generateMetadata({ params }: PageProps<"/lagenheter/[id]">): Promise<Metadata> {
  const { id } = await params;
  const [listing, session, t] = await Promise.all([getListing(idOf(id)), getSession(), getTranslations("meta")]);
  // Låst eller borta: inget för sökmotorer, och inte ens adressen får synas i titeln.
  if (!listing || isLocked(listing, !!session)) return { title: t("pages.listing"), robots: { index: false } };
  const locale = (await getLocale()) as Locale;
  const listingMarket = marketOf(listing.market);
  const info = marketInfo(listingMarket);
  const facts = [
    listing.antalRum != null && formatRum(listing.antalRum, locale),
    listing.yta != null && formatYta(listing.yta),
    listing.hyra != null && t("rent", { rent: formatKr(listing.hyra, locale) }),
  ].filter(Boolean);
  const deadline = info.hasDeadline && listing.annonseradTill ? t("applyBy", { date: formatDate(listing.annonseradTill, locale) }) : "";
  // Enstaka annonser saknar både stadsdel och kommun. Då får köns område stå i stället.
  const place = [...new Set([listing.stadsdel, listing.kommun].filter(Boolean))].join(", ") || t(`places.${listingMarket}`);
  return {
    ...publicMetadata({
      title: t("listingTitle", { address: [listing.gatuadress, listing.stadsdel || listing.kommun].filter(Boolean).join(", ") }),
      description: [t("descriptions.listing", { place, source: info.name }), facts.length ? `${facts.join(", ")}.` : "", deadline].filter(Boolean).join(" "),
      path: listingPath(listing.id),
    }),
    // En uthyrd lägenhet ska inte ligga kvar bland sökträffarna.
    ...(listing.active ? {} : { robots: { index: false } }),
  };
}

export default async function ListingPage({ params }: PageProps<"/lagenheter/[id]">) {
  const { id: rawId } = await params;
  const id = idOf(rawId);
  const [listing, session, t, tc, tAdmin, locale] = await Promise.all([
    getListing(id),
    getSession(),
    getTranslations("listings"),
    getTranslations("common"),
    getTranslations("admin.instagram"),
    getLocale() as Promise<Locale>,
  ]);
  if (!listing) notFound();

  const back = <BackToList label={t("detail.back")} />;

  if (isLocked(listing, !!session)) {
    const next = encodeURIComponent(listingPath(listing.id));
    return (
      <div className="space-y-6">
        {back}
        <div className="card mx-auto flex max-w-md flex-col items-center gap-3 border-accent-line p-6 text-center shadow-lift">
          <span className="grid size-11 place-items-center rounded-2xl bg-brand-600 text-white shadow-soft">
            <Lock className="size-5" />
          </span>
          <h1 className="text-lg font-semibold">{t("detail.lockedTitle")}</h1>
          <p className="text-sm text-muted">
            {t("detail.lockedText", {
              delay: PUBLIC_DELAY_HOURS === 24 ? t("public.delay24") : t("public.delayHours", { hours: PUBLIC_DELAY_HOURS }),
            })}
          </p>
          <div className="mt-1 flex gap-2">
            <Link href={`/login?next=${next}`} className="btn-primary">{tc("login")}</Link>
            <Link href="/register" className="btn-secondary">{tc("register")}</Link>
          </div>
        </div>
      </div>
    );
  }

  const market = marketOf(listing.market);
  const info = marketInfo(market);
  // Utloggade: ingen chans och inget hjärta, precis som i listan.
  const me = session ? await getCurrentUser() : null;
  const canFavorite = !!me && hasPro(me);
  const isAdmin = me?.role === "admin";
  const [queueDate, favorite, igPost, igEligible] = await Promise.all([
    me ? getQueueDate(me.id, market) : null,
    canFavorite ? prisma.favorite.findFirst({ where: { userId: me!.id, listingId: listing.id }, select: { id: true } }) : null,
    // Bara för admin: annonsen går att föreslå till Instagram härifrån.
    isAdmin
      ? prisma.instagramPost.findFirst({ where: { listingId: listing.id, status: { in: ["pending", "publishing", "published", "failed"] } }, orderBy: { createdAt: "desc" }, select: { id: true, token: true, status: true } })
      : null,
    isAdmin ? eligibleCandidate(listing.id).then(Boolean) : false,
  ]);
  // Kötiden räknas på servern; se ChanceMeter om varför.
  const userYears = queueDate ? queueYears(queueDate) : null;
  const showsChance = info.chance === "quartiles" || info.chance === "average";
  // Kötiderna hämtas om direkt från förmedlingen om de är äldre än tio minuter
  // (se queue-refresh-actions.ts). Bara Stockholm har dem, och bara inloggade ser
  // bedömningen – utloggade ger inga anrop.
  const refreshQueue = !!session && market === "stockholm" && listing.active && needsLiveRefresh(listing.queueDatesAt);
  // Bara det chansen behöver går till webbläsaren, och inga för gamla kötider.
  const fresh = withFreshQueueDates(listing);
  const chanceData = {
    kotidQ1: fresh.kotidQ1,
    kotidQ3: fresh.kotidQ3,
    kotidSnitt: fresh.kotidSnitt,
    queueDates: fresh.queueDates,
    queueDatesAt: fresh.queueDatesAt,
  };
  const isNew = isRecent(listing.firstSeenAt);

  const tagKeys = [
    listing.nyproduktion && "nyproduktion",
    listing.ungdom && "ungdom",
    listing.student && "student",
    listing.senior && "senior",
    listing.korttid && "korttid",
    listing.bostadssnabben && info.quickLetTagKey,
    listing.balkong && "balkong",
    listing.hiss && "hiss",
  ].filter(Boolean) as string[];

  const point: MapPoint | null =
    listing.lat != null && listing.lng != null
      ? {
          id: listing.id,
          lat: listing.lat,
          lng: listing.lng,
          gatuadress: listing.gatuadress,
          stadsdel: listing.stadsdel,
          kommun: listing.kommun,
          antalRum: listing.antalRum,
          yta: listing.yta,
          hyra: listing.hyra,
          vaning: listing.vaning,
          url: listing.url,
          nyproduktion: listing.nyproduktion,
          kotidQ1: listing.kotidQ1,
          kotidQ3: listing.kotidQ3,
          kotidSnitt: listing.kotidSnitt,
          sokande: listing.sokande,
          isNew,
        }
      : null;

  return (
    <HoveredListingProvider initialFavorites={favorite ? [listing.id] : []}>
      <div className="space-y-6">
        {back}

        {!listing.active && (
          <p className="flex items-start gap-2 rounded-2xl border border-warn-line bg-warn-soft px-4 py-3 text-sm text-warn">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {t("detail.inactive")}
          </p>
        )}

        {/* `grid-cols-1` och inte bara `grid`: en kolumn utan mall växer med sitt
            bredaste innehåll, och knappens långa text sköt då ut allt utanför
            skärmen på mobilen. */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="card relative self-start overflow-hidden">
            <ListingImages images={listing.images} alt={`${listing.gatuadress}, ${listing.stadsdel}`} />
            {canFavorite && (
              <div className="absolute right-2 top-2 z-10">
                <FavoriteButton listingId={listing.id} />
              </div>
            )}
          </div>

          <div className="space-y-5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                {isNew && (
                  <span className="chip border-accent-line bg-accent-soft text-accent">
                    <Sparkles className="size-3" /> {t("card.new")}
                  </span>
                )}
                <span className="text-sm font-medium text-muted">
                  {listing.stadsdel} · {listing.kommun}
                </span>
              </div>
              <h1 className="mt-1 text-3xl font-bold tracking-tight">{listing.gatuadress}</h1>
              <p className="text-sm font-medium text-accent">{info.name}</p>
            </div>

            <dl className={`grid gap-2 text-sm ${info.hasFloor || info.chance !== "none" ? "grid-cols-4" : "grid-cols-3"}`}>
              <Stat label={t("card.rooms")} value={listing.antalRum == null ? "–" : formatNumber(listing.antalRum, locale)} />
              <Stat label={t("card.area")} value={formatYta(listing.yta)} />
              <Stat label={t("card.rentKr")} value={listing.hyra == null ? "–" : formatNumber(listing.hyra, locale)} />
              {info.hasFloor ? (
                <Stat label={t("card.floor")} value={formatVaning(listing.vaning, locale).replace(/^\D+\s/, "")} />
              ) : info.chance !== "none" ? (
                <Stat label={t("card.applicantsShort")} value={listing.sokande == null ? "–" : formatNumber(listing.sokande, locale)} />
              ) : null}
            </dl>

            {tagKeys.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {tagKeys.map((key) => (
                  <span key={key} className="chip">
                    {t(`tags.${key}`)}
                  </span>
                ))}
              </div>
            )}

            {showsChance && (
              <div className="card overflow-hidden">
                {session ? (
                  <LiveChance
                    listingId={listing.id}
                    listing={chanceData}
                    userRegisteredAt={queueDate}
                    userYears={userYears}
                    refresh={refreshQueue}
                    applicants={listing.sokande != null ? t("card.applicants", { count: listing.sokande }) : null}
                  />
                ) : (
                  <p className="p-4 text-sm text-muted">
                    <Link href={`/login?next=${encodeURIComponent(listingPath(listing.id))}`} className="font-medium text-accent hover:underline">
                      {tc("login")}
                    </Link>{" "}
                    {t("card.loginForChance")}
                    {listing.kotidQ1 != null && listing.kotidQ3 != null && t("card.similarRequired", { q1: listing.kotidQ1, q3: listing.kotidQ3 })}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-1.5 text-sm text-muted">
              {info.hasDeadline && listing.annonseradTill && (
                <p className="inline-flex items-center gap-1.5">
                  <DoorOpen className="size-4" /> {t("card.lastDay", { date: formatDate(listing.annonseradTill, locale) })}
                </p>
              )}
              {(listing.hyresvard || listing.koNamn) && (
                <p className="flex items-center gap-1.5">
                  <Building2 className="size-4" /> {listing.hyresvard ?? listing.koNamn}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <a href={listing.url} target="_blank" rel="noreferrer" className="btn-primary w-full whitespace-normal text-center">
                {t("detail.apply", { source: info.name })} <ArrowUpRight className="size-4" />
              </a>
              <p className="text-center text-xs text-muted">{t("detail.applyHint")}</p>
            </div>

            {isAdmin && (
              <div className="rounded-2xl border border-dashed border-line px-4 py-3 text-sm">
                {igPost ? (
                  <p className="text-muted">
                    {tAdmin("alreadyProposed", { status: tAdmin(`status.${igPost.status}` as "status.pending") })}{" "}
                    {(igPost.status === "pending" || igPost.status === "failed") && (
                      <a href={reviewPath(igPost)} className="font-semibold text-accent hover:underline">
                        {tAdmin("review")}
                      </a>
                    )}
                  </p>
                ) : igEligible ? (
                  <InstagramPropose listingId={listing.id} />
                ) : (
                  <p className="text-muted">{tAdmin("notEligible")}</p>
                )}
              </div>
            )}
          </div>
        </div>

        {point && (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">{t("detail.map")}</h2>
            <ListingsMap points={[point]} market={market} userYears={userYears} />
          </section>
        )}
      </div>
    </HoveredListingProvider>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface px-3 py-2 shadow-soft">
      <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="whitespace-nowrap text-base font-semibold text-ink">{value}</dd>
    </div>
  );
}
