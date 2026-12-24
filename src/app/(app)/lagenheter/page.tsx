import type { Metadata } from "next";
import { ChevronLeft, ChevronRight, Clock3, HelpCircle, LogIn, Lock, Sparkles } from "lucide-react";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getAreaCounts, getAreaMap } from "@/lib/areas";
import { countActiveFilters, parseFilters, filtersToWhere, type SearchParams } from "@/lib/filters";
import { getLocale, getTranslations } from "next-intl/server";
import { dayAgo, formatDateTime, formatYearsShort, hoursAgo, queueTime } from "@/lib/format";
import { queueYears, withFreshQueueDates } from "@/lib/chance";
import { HoveredListingProvider } from "@/components/hovered-listing";
import type { Locale } from "@/i18n/config";
import { getSession } from "@/lib/session";
import { hasPro } from "@/lib/plan";
import { getCurrentMarket, getCurrentUser, getQueueDate } from "@/lib/market-context";
import { marketInfo, type Market } from "@/lib/markets";
import { MarketSwitcher } from "@/components/market-switcher";
import { watchToFilters } from "@/lib/watch-filters";
import { FilterPanel } from "@/components/filter-panel";
import { ListingCard } from "@/components/listing-card";
import { ListingsMap, type MapPoint } from "@/components/listings-map";
import { ListingsBrowser } from "@/components/listings-browser";
import { SortBar } from "@/components/sort-bar";
import { PushGuide } from "@/components/push-guide";
import { parseSorts, sortsToOrderBy } from "@/lib/sort";
import { groupIdentical } from "@/lib/identical";
import { cookies } from "next/headers";
import { hasSearch, parseSavedSearch, savedSearchCookie, searchQueryOf } from "@/lib/saved-search";
import { PUBLIC_DELAY_HOURS } from "@/lib/listing-page";
import { pageParam, pageWindow } from "@/lib/pagination";
import { publicMetadata } from "@/lib/seo";

/** Titel och beskrivning följer den kö som visas. Sökrobotar har ingen cookie och ser Stockholm. */
export async function generateMetadata({ searchParams }: PageProps<"/lagenheter">): Promise<Metadata> {
  const [t, market, sp] = await Promise.all([getTranslations("meta"), getCurrentMarket(), searchParams]);
  const page = pageParam(sp.sida);
  const place = t(`places.${market}`);
  return publicMetadata({
    title: t("listingsTitle", { place }),
    description: t("descriptions.listings", { place, source: marketInfo(market).name }),
    // Filter och sortering ger ingen egen sida för utloggade, men sidbläddringen gör det.
    path: page > 1 ? `/lagenheter?sida=${page}` : "/lagenheter",
  });
}

/** Sidbläddring sker i webbläsaren; det här är bara ett tak på hur mycket vi skickar dit. */
const MAX_LISTINGS = 2000;

/** Utloggade bläddrar fortfarande på servern. */
const PAGE_SIZE = 60;

export default async function ListingsPage({ searchParams }: PageProps<"/lagenheter">) {
  const urlSp = (await searchParams) as SearchParams;
  const t = await getTranslations("listings");
  const locale = (await getLocale()) as Locale;
  const session = await getSession();
  const current = await getCurrentMarket();
  if (!session) return <PublicListings sp={urlSp} market={current} />;

  // Saknar adressen både filter och sortering används den senast sparade sökningen
  // i den här kön (se saved-search.ts). Menylänken går till /lagenheter utan
  // parametrar, och filtret ska finnas kvar när man kommer tillbaka.
  const saved =
    hasSearch(urlSp) || typeof urlSp.bevakning === "string"
      ? null
      : parseSavedSearch((await cookies()).get(savedSearchCookie(current))?.value);
  const sp: SearchParams = saved ? { ...urlSp, ...saved } : urlSp;

  let filters = parseFilters(sp);
  // En bevakning kan gälla en annan förmedling än den man står i just nu; dess
  // träffar visas då i den förmedlingen.
  let market: Market = current;
  if (typeof sp.bevakning === "string") {
    const w = await prisma.watch.findFirst({ where: { id: sp.bevakning, userId: session.user.id } });
    if (w) {
      filters = watchToFilters(w);
      market = w.market as Market;
    }
  }
  const info = marketInfo(market);
  const where = filtersToWhere(filters, market);
  const sorts = parseSorts(sp, market);
  // Antal per område: samma filter som listan, men utan valda kommuner/stadsdelar
  const areaWhere = filtersToWhere({ ...filters, kommuner: [], stadsdelar: [] }, market);

  // Hela träfflistan hämtas i **en** fråga och skickas till webbläsaren, som sköter
  // filtrering efter kartans utsnitt och "visa fler". Det tog bort tre frågor per
  // sidvisning (antal, antal nya och en separat hämtning för kartan), och gör att
  // panorering av kartan inte kostar ett enda anrop.
  //
  // **Allt som kan hämtas samtidigt hämtas samtidigt.** Favoriterna låg tidigare
  // efter det här blocket och väntade på att det skulle bli klart, fast de inte
  // beror på något i det: två extra tur och retur till databasen per sidvisning,
  // och i produktion ligger databasen inte i samma rum som funktionen.
  //
  // Favoriterna hämtas utan filter: de ska gå att visa även när de gått ut eller
  // faller utanför den aktuella sökningen. Egen kö bara i listan, så en
  // Malmöfavorit inte dyker upp i Stockholmslistan – men id:na tas för alla köer,
  // eftersom hjärtat ska vara ifyllt var man än ser annonsen. Favoriter är en
  // Pro-funktion, så för övriga hämtas de inte alls.
  // Redan hämtad av getCurrentMarket ovan, så det här kostar ingen ny fråga.
  const me = (await getCurrentUser())!;
  const canFavorite = hasPro(me);
  const [areas, rawListings, lastRun, queueDate, areaCounts, rawFavoriteRows, favoriteIdRows, presets] = await Promise.all([
    getAreaMap(market),
    prisma.listing.findMany({ where, orderBy: sortsToOrderBy(sorts, market), take: MAX_LISTINGS }),
    prisma.pollRun.findFirst({ where: { ok: true, market }, orderBy: { startedAt: "desc" } }),
    getQueueDate(session.user.id, market),
    getAreaCounts(areaWhere),
    canFavorite
      ? prisma.favorite.findMany({
          where: { userId: session.user.id, listing: { market } },
          include: { listing: true },
          orderBy: { createdAt: "desc" },
        })
      : [],
    canFavorite
      ? prisma.favorite.findMany({ where: { userId: session.user.id }, select: { listingId: true } })
      : [],
    // Sparade sökningar i den kö som visas (se search-preset-actions.ts).
    prisma.searchPreset.findMany({
      where: { userId: session.user.id, market },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, query: true },
    }),
  ]);

  // Kötider äldre än QUEUE_DATES_FRESH_MS tas bort här, på servern, så att ingen
  // inaktuell "ingen före dig" når webbläsaren (se chance.ts).
  const listings = rawListings.map((l) => withFreshQueueDates(l));
  const favoriteRows = rawFavoriteRows.map((f) => ({ ...f, listing: withFreshQueueDates(f.listing) }));
  const favoriteIds = new Set(favoriteIdRows.map((f) => f.listingId));
  const total = listings.length;
  const cutoff = dayAgo();
  const newLast24h = listings.filter((l) => l.firstSeenAt >= cutoff).length;


  const activeCount = countActiveFilters(filters);
  const qt = queueDate ? queueTime(queueDate) : null;
  const userYears = queueDate ? queueYears(queueDate) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-sm font-medium text-accent">{info.name}</p>
          <p className="mt-1 text-sm text-muted">
            {t("count", { count: total })}
            {activeCount > 0 && t("matchFilter")} · {t("newLast24h", { count: newLast24h })}
            {lastRun?.finishedAt && ` · ${t("updatedAt", { time: formatDateTime(lastRun.finishedAt, locale) })}`}
          </p>
        </div>
        <Link
          href="/konto"
          className={`flex items-center gap-3 rounded-2xl border px-4 py-2.5 shadow-soft transition hover:shadow-lift ${
            qt ? "border-accent-line bg-surface" : "border-warn-line bg-warn-soft"
          }`}
        >
          <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${qt ? "bg-accent-soft text-accent" : "bg-warn-soft text-warn"}`}>
            {qt ? <Clock3 className="size-4.5" /> : <HelpCircle className="size-4.5" />}
          </span>
          <span className="leading-tight">
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-muted">{t("queueBadge.label")}</span>
            {qt ? (
              <span className="block text-base font-bold text-ink">
                {t("queueBadge.value", { years: qt.years, days: qt.days })}
                <span className="ml-1.5 text-xs font-medium text-muted">≈ {formatYearsShort(userYears!, locale)}</span>
              </span>
            ) : (
              <span className="block text-sm font-semibold text-warn">{t("queueBadge.missing")}</span>
            )}
          </span>
        </Link>
      </div>

      <PushGuide variant="banner" />

      <HoveredListingProvider initialFavorites={[...favoriteIds]}>
        <ListingsBrowser
          listings={listings}
          market={market}
          favoriteListings={canFavorite ? favoriteRows.map((f) => f.listing) : []}
          userRegisteredAt={queueDate}
          userYears={userYears}
          canFavorite={canFavorite}
          filterPanel={
            <FilterPanel areas={areas} filters={filters} activeCount={activeCount} counts={areaCounts} market={market} presets={presets} />
          }
          sortBar={<SortBar sorts={sorts} sp={sp} market={market} />}
          restoredSearch={saved ? searchQueryOf(saved) : undefined}
        />
      </HoveredListingProvider>

    </div>
  );
}

/**
 * Begränsat läge för utloggade: alla tillgängliga annonser (vanliga kön), nyast först,
 * med sidbläddring. Filter, sortering, karta, chans och bevakningar kräver inloggning,
 * och eventuella filter-/sorteringsparametrar i adressen ignoreras här.
 */
async function PublicListings({ sp, market }: { sp: SearchParams; market: Market }) {
  const t = await getTranslations("listings");
  const tc = await getTranslations("common");
  const tm = await getTranslations("markets");
  const locale = (await getLocale()) as Locale;
  const info = marketInfo(market);
  const page = pageParam(sp.sida);
  const delayCutoff = hoursAgo(PUBLIC_DELAY_HOURS);
  const base = filtersToWhere(parseFilters({}), market);
  const where = { AND: [base, { firstSeenAt: { lte: delayCutoff } }] };
  const hiddenWhere = { AND: [base, { firstSeenAt: { gt: delayCutoff } }] };
  const [total, listings, hiddenCount, lastRun, mapRows] = await Promise.all([
    prisma.listing.count({ where }),
    prisma.listing.findMany({ where, orderBy: [{ firstSeenAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.listing.count({ where: hiddenWhere }),
    prisma.pollRun.findFirst({ where: { ok: true, market }, orderBy: { startedAt: "desc" } }),
    prisma.listing.findMany({
      where: { ...where, lat: { not: null }, lng: { not: null } },
      orderBy: [{ firstSeenAt: "desc" }, { id: "desc" }],
      take: 1500,
      select: {
        id: true, lat: true, lng: true, gatuadress: true, stadsdel: true, kommun: true,
        antalRum: true, yta: true, hyra: true, vaning: true, url: true, nyproduktion: true, firstSeenAt: true,
        kotidQ1: true, kotidQ3: true, kotidSnitt: true, sokande: true,
      },
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const cutoff = dayAgo();
  const delayLabel = PUBLIC_DELAY_HOURS === 24 ? t("public.delayLabel24") : t("public.delayLabelHours", { hours: PUBLIC_DELAY_HOURS });
  const mapPoints: MapPoint[] = mapRows.map((r) => ({
    id: r.id, lat: r.lat!, lng: r.lng!, gatuadress: r.gatuadress, stadsdel: r.stadsdel, kommun: r.kommun,
    antalRum: r.antalRum, yta: r.yta, hyra: r.hyra, vaning: r.vaning, url: r.url, nyproduktion: r.nyproduktion,
    kotidQ1: r.kotidQ1, kotidQ3: r.kotidQ3, kotidSnitt: r.kotidSnitt, sokande: r.sokande,
    isNew: r.firstSeenAt >= cutoff, favorited: false,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">{t("publicTitle")}</h1>
        <p className="text-sm font-medium text-accent">{info.name}</p>
        <p className="mt-1 text-sm text-muted">
          {t("count", { count: total })}
          {hiddenCount > 0 && ` · ${t("public.hiddenCount", { count: hiddenCount, label: delayLabel })}`}
          {lastRun?.finishedAt && ` · ${t("updatedAt", { time: formatDateTime(lastRun.finishedAt, locale) })}`}
        </p>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold">{tm("publicTitle")}</h2>
        <p className="mt-0.5 mb-3 text-sm text-muted">{tm("publicLead")}</p>
        <MarketSwitcher current={market} />
      </div>

      <div className="card flex flex-col gap-4 border-accent-line bg-gradient-to-br from-accent-soft to-surface p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface text-accent shadow-soft">
            <Sparkles className="size-5" />
          </span>
          <div>
            <p className="font-semibold">
              {PUBLIC_DELAY_HOURS > 0
                ? t("public.bannerDelayed", {
                    delay: PUBLIC_DELAY_HOURS === 24 ? t("public.delay24") : t("public.delayHours", { hours: PUBLIC_DELAY_HOURS }),
                  })
                : t("public.bannerFull")}
            </p>
            <p className="text-sm text-muted">{t("public.bannerLead")}</p>
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <Link href="/login" className="btn-secondary">
            <LogIn className="size-4" /> {tc("login")}
          </Link>
          <Link href="/register" className="btn-primary">
            {tc("register")}
          </Link>
        </div>
      </div>

      <HoveredListingProvider>
        <div className="space-y-6">
          <ListingsMap points={mapPoints} market={market} userYears={null} sticky />

          {hiddenCount > 0 && page === 1 && <HiddenTeaser count={hiddenCount} label={delayLabel} />}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {/* Sidbläddringen här sker på servern, så likadana slås bara ihop inom sidan. */}
            {groupIdentical(listings).map(({ listing: l, count }, i) => (
              <ListingCard key={l.id} listing={l} index={i} showChance={false} identicalCount={count} />
            ))}
          </div>
        </div>
      </HoveredListingProvider>

      {pages > 1 && (
        <nav aria-label={t("pagination.label")} className="flex flex-wrap items-center justify-center gap-1.5 text-sm">
          {page > 1 && (
            <Link href={`/lagenheter?sida=${Math.min(page, pages) - 1}`} aria-label={t("pagination.previous")} className="btn-ghost px-2 py-1.5">
              <ChevronLeft className="size-4" />
            </Link>
          )}
          {pageWindow(page, pages).map((p, i) =>
            p === "…" ? (
              <span key={`gap-${i}`} className="px-1 text-muted">
                …
              </span>
            ) : (
              <Link
                key={p}
                href={`/lagenheter?sida=${p}`}
                aria-current={p === page ? "page" : undefined}
                className={p === page ? "btn-primary px-3 py-1.5" : "btn-secondary px-3 py-1.5"}
              >
                {p}
              </Link>
            ),
          )}
          {page < pages && (
            <Link href={`/lagenheter?sida=${page + 1}`} aria-label={t("pagination.next")} className="btn-ghost px-2 py-1.5">
              <ChevronRight className="size-4" />
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}

/** Låst teaser: suddade platshållarkort (ingen riktig data) och antal dolda nya annonser. */
async function HiddenTeaser({ count, label }: { count: number; label: string }) {
  const t = await getTranslations("listings");
  const tc = await getTranslations("common");
  const widths = [
    ["w-32", "w-40"],
    ["w-28", "w-48"],
    ["w-36", "w-44"],
  ];
  return (
    <div className="grid">
      <div className="grid gap-4 [grid-area:1/1] sm:grid-cols-2 xl:grid-cols-3" aria-hidden>
        {widths.map(([a, b], i) => (
          <div key={i} className={`card select-none p-5 blur-[6px] ${i === 2 ? "hidden xl:block" : i === 1 ? "hidden sm:block" : ""}`}>
            <div className="flex items-center gap-2">
              <span className="chip border-accent-line bg-accent-soft text-accent">{t("card.new")}</span>
              <span className={`h-3 rounded bg-line ${a}`} />
            </div>
            <div className={`mt-3 h-5 rounded bg-faint/60 ${b}`} />
            <div className="mt-4 grid grid-cols-4 gap-2">
              {[0, 1, 2, 3].map((k) => (
                <div key={k} className="h-12 rounded-xl bg-canvas" />
              ))}
            </div>
            <div className="mt-4 flex gap-2">
              <span className="h-6 w-16 rounded-full bg-subtle" />
              <span className="h-6 w-12 rounded-full bg-subtle" />
            </div>
            <div className="mt-4 h-3 w-full rounded bg-subtle" />
          </div>
        ))}
      </div>
      <div className="relative z-10 flex items-center justify-center p-2 [grid-area:1/1] sm:p-4">
        <div className="card flex max-w-md flex-col items-center gap-3 border-accent-line p-5 text-center shadow-lift sm:p-6">
          <span className="grid size-11 place-items-center rounded-2xl bg-brand-600 text-white shadow-soft">
            <Lock className="size-5" />
          </span>
          <p className="text-lg font-semibold">{t("public.teaserTitle", { count, label })}</p>
          <p className="text-sm text-muted">{t("public.teaserText")}</p>
          <div className="mt-1 flex gap-2">
            <Link href="/login" className="btn-secondary">{tc("login")}</Link>
            <Link href="/register" className="btn-primary">{tc("register")}</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
