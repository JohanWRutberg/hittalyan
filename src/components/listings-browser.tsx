"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight, Heart, MapPin } from "lucide-react";
import type { Listing } from "@/generated/prisma/client";
import { ListingCard } from "@/components/listing-card";
import { ListingsMap, type MapBounds, type MapPoint } from "@/components/listings-map";
import { useHoveredListing } from "@/components/hovered-listing";
import { isRecent } from "@/lib/format";
import { PAGE_SIZES, pageSizeServerSnapshot, readPageSize, subscribePageSize, writePageSize } from "@/lib/page-size";
import { LAYOUT_GRID, cardLayoutServerSnapshot, readCardLayout, subscribeCardLayout } from "@/lib/card-layout";
import { CardLayoutSwitcher } from "@/components/card-layout-switcher";
import type { Market } from "@/lib/markets";
import { groupIdentical } from "@/lib/identical";
import { ListingsNavProvider, useListingsNavState } from "@/components/listings-nav";
import { usePageLoading } from "@/lib/page-loading";
import { listSignature, saveListView, takeListView } from "@/lib/list-view";
import { listingPath } from "@/lib/listing-page";
import { pageWindow } from "@/lib/pagination";

/** Kartans markörer har ett eget tak; korten paginerar så det räcker gott. */
const MAX_MARKERS = 1500;

/**
 * Listan och kartan tillsammans.
 *
 * Hela träfflistan skickas hit en gång (hela Stockholm är ~33 kB komprimerat, mindre
 * än ett enda annonsfoto). Filtrering efter kartans utsnitt och sidbläddring sker
 * därför **helt i webbläsaren** – att panorera kartan eller byta sida kostar inte ett
 * enda anrop till servern, och belastar varken Vercel eller databasen.
 *
 * Sorteringen ligger kvar på servern: listan kommer redan sorterad, och både
 * filtrering och paginering här bevarar ordningen.
 */
export function ListingsBrowser({
  listings,
  market,
  favoriteListings,
  userRegisteredAt,
  userYears,
  canFavorite,
  filterPanel,
  sortBar,
  restoredSearch,
}: {
  listings: Listing[];
  market: Market;
  /** Alla sparade favoriter i den här kön, oavsett filter och om de gått ut. */
  favoriteListings: Listing[];
  userRegisteredAt: Date | null;
  /** Uträknad på servern; se ChanceMeter. */
  userYears: number | null;
  canFavorite: boolean;
  /** Sorteringsraden renderas på servern och skickas in som färdigt innehåll. */
  filterPanel: React.ReactNode;
  sortBar: React.ReactNode;
  /**
   * Sökningen servern hämtade ur cookien, när adressen saknade en egen (se
   * `saved-search.ts`). Skrivs in i adressen, så att den går att dela och ladda om.
   */
  restoredSearch?: string;
}) {
  const t = useTranslations("listings");
  const { favorites } = useHoveredListing();
  // Sortering och filter navigerar via listan, så att den kan tonas ned medan
  // servern räknar fram den nya (se listings-nav.tsx).
  const nav = useListingsNavState(market, restoredSearch);
  // Laddningshuset medan en sökning, sortering eller rensning laddas.
  usePageLoading(nav.pending, t("loading"));

  // Ingen ny navigering, bara adressen: listan är redan hämtad med den här
  // sökningen. Next fångar replaceState, så useSearchParams följer med.
  useEffect(() => {
    if (restoredSearch && !window.location.search) {
      window.history.replaceState(null, "", `/lagenheter?${restoredSearch}`);
    }
  }, [restoredSearch]);
  const [bounds, setBounds] = useState<MapBounds | null>(null);
  const [page, setPage] = useState(1);
  // Går att stänga av, för den som hellre bläddrar hela träfflistan.
  const [followMap, setFollowMap] = useState(true);
  const pageSize = useSyncExternalStore(subscribePageSize, readPageSize, pageSizeServerSnapshot);
  const layout = useSyncExternalStore(subscribeCardLayout, readCardLayout, cardLayoutServerSnapshot);

  // Kartan skickar nytt utsnitt vid varje moveend; en ny callback får inte
  // bygga om kartan, därför useCallback.
  const onBoundsChange = useCallback((b: MapBounds) => setBounds(b), []);

  // Rent visningsfilter, som kartutsnittet: ligger i sidans tillstånd och inte i
  // adressen, eftersom hela träfflistan redan finns i webbläsaren.
  const [onlyFavorites, setOnlyFavorites] = useState(false);

  // Tillbaka från en annons: stå där man stod (se list-view.ts). Läses i en
  // layout-effekt, alltså efter hydreringen – serverns HTML vet inget om
  // sessionStorage – men före första målningen, så sida 1 aldrig hinner synas.
  const sig = useMemo(() => listSignature(market, listings), [market, listings]);
  const [initialView, setInitialView] = useState<{ center: [number, number]; zoom: number } | null>(null);
  const restoreScroll = useRef<number | null>(null);
  useLayoutEffect(() => {
    const view = takeListView(sig);
    if (!view) return;
    /* eslint-disable react-hooks/set-state-in-effect -- engångsåterställning ur sessionStorage, som inte finns vid serverrenderingen */
    setPage(view.page);
    setFollowMap(view.followMap);
    setOnlyFavorites(view.onlyFavorites);
    if (view.bounds) {
      setBounds(view.bounds);
      setInitialView({ center: view.bounds.center, zoom: view.bounds.zoom });
    }
    /* eslint-enable react-hooks/set-state-in-effect */
    restoreScroll.current = view.scrollY;
    // Bara vid montering: en ny sökning ska inte plocka upp ett gammalt läge.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Scrollen sätts när den återställda sidan väl är ritad, annars är sidan för kort.
  useEffect(() => {
    if (restoreScroll.current == null) return;
    const y = restoreScroll.current;
    restoreScroll.current = null;
    requestAnimationFrame(() => window.scrollTo({ top: y, behavior: "instant" }));
  });
  // Räknas på den separata listan, så utgångna favoriter syns i siffran.
  const favoriteCount = useMemo(() => favoriteListings.filter((l) => favorites.has(l.id)).length, [favoriteListings, favorites]);

  const points: MapPoint[] = useMemo(
    () =>
      listings
        .filter((l) => l.lat != null && l.lng != null)
        .slice(0, MAX_MARKERS)
        .map((l) => ({
          id: l.id,
          lat: l.lat!,
          lng: l.lng!,
          gatuadress: l.gatuadress,
          stadsdel: l.stadsdel,
          kommun: l.kommun,
          antalRum: l.antalRum,
          yta: l.yta,
          hyra: l.hyra,
          vaning: l.vaning,
          url: l.url,
          nyproduktion: l.nyproduktion,
          kotidQ1: l.kotidQ1,
          kotidQ3: l.kotidQ3,
          kotidSnitt: l.kotidSnitt,
          sokande: l.sokande,
          isNew: isRecent(l.firstSeenAt),
        })),
    // Favoriterna ligger **inte** här. Hade de gjort det hade `points` bytt
    // identitet vid varje hjärtklick, och kartan byggt om alla markörer (upp till
    // 1 500) och ramat om kameran. Hjärtat på markören sätts i stället av en egen
    // effekt i kartan, på just den markör det gäller.
    [listings],
  );

  const visible = useMemo(() => {
    // Favoritläget är en sparad samling, inte en sökning: det visar allt du
    // sparat och påverkas därför varken av filtren eller av kartans utsnitt.
    // Listan krymper direkt när du avmarkerar något, eftersom `favorites` är
    // samma delade tillstånd som hjärtat på korten.
    if (onlyFavorites) return favoriteListings.filter((l) => favorites.has(l.id));

    const rows = listings;
    if (!followMap || !bounds) return rows;
    return rows.filter((l) => {
      // Annonser utan koordinater ska inte försvinna bara för att förmedlingen
      // saknar position för dem.
      if (l.lat == null || l.lng == null) return true;
      return l.lat >= bounds.south && l.lat <= bounds.north && l.lng >= bounds.west && l.lng <= bounds.east;
    });
  }, [listings, bounds, followMap, onlyFavorites, favorites, favoriteListings]);

  // Likadana lägenheter blir ett kort. Inte i favoritläget: där är varje sparad
  // lägenhet ett eget val, och ska synas som en egen rad.
  const cards = useMemo(
    () => (onlyFavorites ? visible.map((listing) => ({ listing, count: 1 })) : groupIdentical(visible, favorites)),
    [visible, onlyFavorites, favorites],
  );

  const hiddenByMap = visible.length < listings.length;
  // Sidbläddringen räknar kort, inte lägenheter: det är korten som tar plats.
  const pages = Math.max(1, Math.ceil(cards.length / pageSize));
  // Panorering kan krympa listan under den sida man står på.
  const current = Math.min(page, pages);
  const start = (current - 1) * pageSize;
  const shown = cards.slice(start, start + pageSize);

  // Ett sidbyte visar den nya sidan från början. Utan det stod man kvar längst ned,
  // där sidbläddringen ligger, och såg slutet av nästa sida. Toppen av skärmen
  // täcks av den fastnaglade panelen (karta, filter, sortering) och av menyn, som
  // kommer tillbaka när sidan scrollar uppåt – listan ska börja under båda.
  const resultsRef = useRef<HTMLDivElement>(null);
  const changePage = useCallback((p: number) => {
    setPage(p);
    const el = resultsRef.current;
    if (!el) return;
    const panel = document.querySelector<HTMLElement>("[data-listings-panel]");
    const panelH = panel && getComputedStyle(panel).position === "sticky" ? panel.offsetHeight : 0;
    const covered = (document.querySelector("header")?.offsetHeight ?? 0) + panelH + 12;
    const top = el.getBoundingClientRect().top;
    if (top >= covered) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: Math.max(0, window.scrollY + top - covered), behavior: smooth ? "smooth" : "auto" });
  }, []);

  // Sparar var man står precis innan en annons öppnas, från ett kort eller kartan.
  const openListing = useCallback(
    (id: string) =>
      saveListView({ sig, to: listingPath(id), page: current, scrollY: window.scrollY, followMap, onlyFavorites, bounds }),
    [sig, current, followMap, onlyFavorites, bounds],
  );

  return (
    <ListingsNavProvider value={nav}>
    <div className="space-y-6">
      {/* Kartan överst, sedan filtret och sorteringen – alla i kartans egen
          fastnaglade behållare. Som egna sticky-element fastnade de på top 0,
          alltså bakom kartan, och hoppade först ned när deras sentinel nådde toppen. */}
      <ListingsMap
        points={points}
        market={market}
        userYears={userYears}
        sticky
        belowMap={filterPanel}
        footer={sortBar}
        onBoundsChange={onBoundsChange}
        initialView={initialView}
        onOpenListing={openListing}
      />

      <div ref={resultsRef} className="flex flex-wrap items-center justify-between gap-3">
        {/* Visas bara när kartan faktiskt döljer något, så raden inte skräpar. */}
        {hiddenByMap || !followMap ? (
          <span className="inline-flex items-center gap-2 rounded-xl border border-accent-line bg-accent-soft px-3 py-1.5 text-sm text-accent-strong">
            <MapPin className="size-4 shrink-0 text-accent" />
            {followMap
              ? t("viewport.showing", { count: visible.length, total: listings.length })
              : t("viewport.showingAll", { total: listings.length })}
            <button
              type="button"
              onClick={() => {
                setFollowMap((v) => !v);
                setPage(1);
              }}
              className="font-semibold text-accent hover:underline"
            >
              {followMap ? t("viewport.showAll") : t("viewport.followMap")}
            </button>
          </span>
        ) : (
          <span />
        )}

        {/* En vanlig ruta och inte en <label>: en label hör till sitt första
            klickbara element, och ett klick på "per sida" slog då om favoritläget
            (eller kortens layout). Bara sidstorleken har en egen label. */}
        <div className="inline-flex items-center gap-2 text-sm text-muted">
          {canFavorite && (
            <button
              type="button"
              aria-pressed={onlyFavorites}
              onClick={() => {
                setOnlyFavorites((v) => !v);
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                onlyFavorites
                  ? "border-accent-line-strong bg-accent-soft text-accent"
                  : "border-line bg-surface text-muted hover:text-ink"
              }`}
            >
              <Heart className={`size-3.5 ${onlyFavorites ? "fill-current" : ""}`} />
              {t("onlyFavorites")}
              <span className="text-muted">{favoriteCount}</span>
            </button>
          )}
          <CardLayoutSwitcher />
          <label className="inline-flex items-center gap-2">
          {t("perPage.label")}
          <select
            value={pageSize}
            onChange={(e) => {
              writePageSize(Number(e.currentTarget.value));
              setPage(1);
            }}
            className="input w-auto py-1.5"
          >
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          </label>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="card p-12 text-center text-muted">
          {onlyFavorites && favoriteCount === 0 ? t("noFavorites") : hiddenByMap ? t("viewport.empty") : t("empty")}
        </div>
      ) : (
        <>
        {onlyFavorites && visible.some((l) => !l.active) && (
          <p className="mb-3 text-sm text-muted">{t("favoritesExpired")}</p>
        )}
        {/* Tonas ned medan en ny sortering eller ett nytt filter laddas: den gamla
            listan står kvar, men syns vara på väg att bytas. */}
        <div
          aria-busy={nav.pending || undefined}
          className={`${LAYOUT_GRID[layout]} transition-opacity duration-200 ${nav.pending ? "opacity-50" : ""}`}
        >
          {shown.map(({ listing: l, count }, i) => (
            <div key={l.id} className={onlyFavorites && !l.active ? "opacity-60" : ""}>
            <ListingCard
              listing={l}
              index={i}
              userRegisteredAt={userRegisteredAt}
              userYears={userYears}
              canFavorite={canFavorite}
              layout={layout}
              identicalCount={count}
              onOpen={() => openListing(l.id)}
            />
            </div>
          ))}
        </div>
        </>
      )}

      {pages > 1 && <Pagination page={current} pages={pages} onChange={changePage} />}
    </div>
    </ListingsNavProvider>
  );
}

/** Sidbläddring med ett fönster kring aktuell sida, så raden inte växer okontrollerat. */
function Pagination({ page, pages, onChange }: { page: number; pages: number; onChange: (p: number) => void }) {
  const t = useTranslations("listings");
  const numbers = pageWindow(page, pages);

  return (
    <nav className="flex flex-wrap items-center justify-center gap-1.5 text-sm" aria-label={t("pagination.label")}>
      <button
        type="button"
        disabled={page === 1}
        onClick={() => onChange(page - 1)}
        aria-label={t("pagination.previous")}
        className="btn-ghost px-2 py-1.5 disabled:opacity-40"
      >
        <ChevronLeft className="size-4" />
      </button>
      {numbers.map((n, i) =>
        n === "…" ? (
          <span key={`gap-${i}`} className="px-1 text-muted">
            …
          </span>
        ) : (
          <button
            key={n}
            type="button"
            aria-current={n === page ? "page" : undefined}
            onClick={() => onChange(n)}
            className={n === page ? "btn-primary px-3 py-1.5" : "btn-secondary px-3 py-1.5"}
          >
            {n}
          </button>
        ),
      )}
      <button
        type="button"
        disabled={page === pages}
        onClick={() => onChange(page + 1)}
        aria-label={t("pagination.next")}
        className="btn-ghost px-2 py-1.5 disabled:opacity-40"
      >
        <ChevronRight className="size-4" />
      </button>
    </nav>
  );
}
