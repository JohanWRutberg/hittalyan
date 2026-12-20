"use client";

import { useCallback, useEffect, useRef, useState, useLayoutEffect } from "react";
import type { Map as MapLibreMap, Marker } from "maplibre-gl";
import type * as MapLibre from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Maximize2, Minimize2, MapPin } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { formatKr, formatRum, formatVaning, formatYta } from "@/lib/format";
import { chanceFor, chanceRange } from "@/lib/chance";
import { formatYearsShort } from "@/lib/format";
import { useHoveredListing } from "@/components/hovered-listing";
import { marketInfo, type Market } from "@/lib/markets";
import { useResolvedTheme } from "@/lib/use-theme";
import { RevealResultsProvider, StickyPanelProvider, SuspendStickyProvider } from "@/components/sticky-panel";
import { CollapseToggle, ROW_GRID, ROW_TOGGLE } from "@/components/collapse-toggle";
import type { Locale } from "@/i18n/config";
import { listingPath } from "@/lib/listing-page";

export interface MapPoint {
  id: string;
  lat: number;
  lng: number;
  gatuadress: string;
  stadsdel: string;
  kommun: string;
  antalRum: number | null;
  yta: number | null;
  hyra: number | null;
  vaning: number | null;
  url: string;
  nyproduktion: boolean;
  kotidQ1: number | null;
  kotidQ3: number | null;
  kotidSnitt: number | null;
  sokande: number | null;
  isNew: boolean;
}

interface Group {
  key: string;
  lat: number;
  lng: number;
  items: MapPoint[];
  hasNew: boolean;
}

// OpenFreeMap: fria vektorkartor utan API-nyckel. Positron är den ljusa, rena
// stilen; dark är dess mörka motsvarighet. En vit karta mitt i ett mörkt
// gränssnitt lyser som en ficklampa, så stilen följer temat.
const STYLE_URLS = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
} as const;

/**
 * OpenFreeMaps mörka stil är nästan svart (rgb(12,12,12)) och neutralt grå. Mot
 * vårt kort (#18222e) blir den ett hål, och den gråa tonen krockar med den
 * blågrå paletten. Vi lyfter därför grundlagren i stället för att lägga ett
 * CSS-filter över canvasen: ett filter hade kostat GPU-arbete vid varje
 * panorering, och mobilen är känslig för sådant.
 */
/** Något mörkare än kortet, så kartan läses som innehåll och inte som ett hål. */
const DARK_LAND = "#16202b";
/** Blåare än landet, så vatten fortfarande går att skilja ut. */
const DARK_WATER = "#1d2a3a";

function tuneDarkStyle(map: MapLibreMap) {
  if (document.documentElement.dataset.theme !== "dark") return;
  // Lagren kan saknas om OpenFreeMap gör om stilen; då lämnas den som den är.
  if (map.getLayer("background")) map.setPaintProperty("background", "background-color", DARK_LAND);
  if (map.getLayer("water")) map.setPaintProperty("water", "fill-color", DARK_WATER);
  if (map.getLayer("waterway")) map.setPaintProperty("waterway", "line-color", DARK_WATER);
}

const MAX_MARKERS = 1500;

/**
 * Hur stort område kartan som mest ramar in när den öppnas, i grader latitud.
 * Sverige är knappt 14 grader från Smygehuk till Treriksröset, så det här är
 * ungefär halva landet.
 *
 * En rikstäckande kö har annonser från Ystad till Kiruna, och att rama in dem
 * alla gör varje nål till ett stoft mitt i en nästan tom karta. Tidigare fanns
 * i stället ett *golv* för zoomen (8.3): då hamnade rikstäckande köer på
 * förmedlingens centrumkoordinat med resten av landet utanför rutan – och
 * eftersom listan följer kartans utsnitt såg man bara en bråkdel av annonserna
 * när sidan öppnades. Ett tak på hur stort område som ramas in gör i stället
 * rätt sak för både en enskild stad och hela landet.
 */
const MAX_FIT_SPAN_DEG = 7;

/**
 * Rutan kartan ska öppna i: annonsernas utbredning, men aldrig större än
 * MAX_FIT_SPAN_DEG. Blir den för stor behålls den halva av landet som har
 * annonserna – **medianens** latitud i mitten, inte utbredningens mittpunkt,
 * eftersom en ensam annons i Kiruna annars drar ramen norrut genom ren tomhet.
 * De annonser som hamnar utanför får man panorera till.
 */
function fitArea(groups: Group[]): [[number, number], [number, number]] {
  const lats = groups.map((g) => g.lat).sort((a, b) => a - b);
  let inside = groups;
  if (lats[lats.length - 1] - lats[0] > MAX_FIT_SPAN_DEG) {
    const mid = lats[Math.floor(lats.length / 2)];
    const near = groups.filter((g) => Math.abs(g.lat - mid) <= MAX_FIT_SPAN_DEG / 2);
    if (near.length) inside = near;
  }
  const lat = inside.map((g) => g.lat);
  const lng = inside.map((g) => g.lng);
  return [
    [Math.min(...lng), Math.min(...lat)],
    [Math.max(...lng), Math.max(...lat)],
  ];
}

/**
 * Väntar tills webbläsaren är ledig. MapLibre är sidans tyngsta skript – runt
 * 260 kB som tar ett par sekunder att köra på en mobil – och laddades förut direkt
 * när kartan monterades. Det hamnade då mitt i sidans första målning: Lighthouse
 * såg sidans största text vänta 2,6 s på att ritas, lika länge som MapLibre körde.
 * Nu ritas sidan först och kartan laddas i första lediga ögonblick efter. Taket
 * gör att kartan ändå kommer på en upptagen sida.
 */
function whenIdle(): Promise<void> {
  return new Promise((resolve) => {
    if ("requestIdleCallback" in window) requestIdleCallback(() => resolve(), { timeout: 2000 });
    else setTimeout(resolve, 200);
  });
}

/**
 * maplibre-gl levereras som UMD. Beroende på bundler hamnar API:t antingen
 * som namnexporter eller under `default`, så vi hanterar båda.
 */
let workerConfigured = false;
async function loadMapLibre(): Promise<typeof MapLibre> {
  const mod = (await import("maplibre-gl")) as unknown as { default?: typeof MapLibre; Map?: unknown };
  const ml = typeof mod.Map === "function" ? (mod as unknown as typeof MapLibre) : mod.default;
  if (!ml || typeof ml.Map !== "function") throw new Error("maplibre-gl kunde inte laddas");
  if (!workerConfigured) {
    // Bundlern kan inte räkna ut var worker-filen ligger; vi serverar den själva
    // (kopieras av scripts/copy-maplibre-worker.mjs).
    ml.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
    workerConfigured = true;
  }
  return ml;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function groupPoints(points: MapPoint[]): Group[] {
  const map = new Map<string, Group>();
  for (const p of points.slice(0, MAX_MARKERS)) {
    const key = `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
    const g = map.get(key);
    if (g) {
      g.items.push(p);
      g.hasNew ||= p.isNew;
    } else {
      map.set(key, { key, lat: p.lat, lng: p.lng, items: [p], hasNew: p.isNew });
    }
  }
  return [...map.values()];
}

interface PopupText {
  more: (n: number) => string;
  isNew: string;
  newBuild: string;
  chanceLabel: (level: string) => string;
  chanceTitle: (q1: number, q3: number) => string;
  averageTitle: (years: string) => string;
  applicants: (count: number) => string;
  favorite: string;
  etAl: string;
  locale: Locale;
}

/**
 * Popupens innehåll byggs som HTML-sträng, och **när den öppnas** – inte när
 * markören skapas. Markörerna byggs inte om när man favoritmarkerar (de kan vara
 * 1 500), så hjärtat här måste läsas ur favoritmängden i det ögonblick popupen
 * visas, annars visar den läget som gällde när kartan senast ritades om.
 */
function popupHtml(g: Group, userYears: number | null, tx: PopupText, favorites: ReadonlySet<string>) {
  const first = g.items[0];
  const rows = g.items
    .slice(0, 6)
    .map((p) => {
      // Väst har bara ett områdessnitt, Syd och Uppsala ingen kötidsstatistik alls.
      const range = chanceRange(p);
      const c = chanceFor(userYears, range?.q1, range?.q3);
      const title =
        p.kotidQ1 != null && p.kotidQ3 != null
          ? tx.chanceTitle(p.kotidQ1, p.kotidQ3)
          : p.kotidSnitt != null
            ? tx.averageTitle(formatYearsShort(p.kotidSnitt, tx.locale))
            : "";
      const chance =
        c.level !== "unknown"
          ? `<span class="lm-popup__chance lm-popup__chance--${c.level}" title="${escapeHtml(title)}">${escapeHtml(tx.chanceLabel(c.level))}</span>`
          : p.sokande != null
            ? `<span class="lm-popup__applicants">${escapeHtml(tx.applicants(p.sokande))}</span>`
            : "";
      return `
      <a class="lm-popup__row" href="${escapeHtml(listingPath(p.id))}" data-listing-id="${escapeHtml(p.id)}">
        <span class="lm-popup__main">${escapeHtml(formatRum(p.antalRum, tx.locale))} · ${escapeHtml(formatYta(p.yta))} · ${escapeHtml(formatVaning(p.vaning, tx.locale))}</span>
        <span class="lm-popup__rent">${escapeHtml(formatKr(p.hyra, tx.locale))}</span>
        ${chance}
        ${favorites.has(p.id) ? `<span class="lm-popup__fav" title="${escapeHtml(tx.favorite)}">${HEART_SVG}</span>` : ""}
        ${p.isNew ? `<span class="lm-popup__new">${escapeHtml(tx.isNew)}</span>` : ""}
      </a>`;
    })
    .join("");
  const more = g.items.length > 6 ? `<div class="lm-popup__more">${escapeHtml(tx.more(g.items.length - 6))}</div>` : "";
  const sameStreet = g.items.every((p) => p.gatuadress === first.gatuadress);
  const title = sameStreet ? first.gatuadress : `${first.gatuadress} ${tx.etAl}`;
  return `
    <div class="lm-popup">
      <div class="lm-popup__title">${escapeHtml(title)}</div>
      <div class="lm-popup__sub">${escapeHtml(first.stadsdel)} · ${escapeHtml(first.kommun)}${first.nyproduktion ? ` · ${escapeHtml(tx.newBuild)}` : ""}</div>
      <div class="lm-popup__rows">${rows}</div>
      ${more}
    </div>`;
}

/** Litet fyllt hjärta, används på markören och i popupen. */
const HEART_SVG =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 14.8 6.9 13.8C3 10.3 .5 8 .5 5.2.5 2.9 2.3 1.1 4.6 1.1c1.3 0 2.5.6 3.4 1.6.9-1 2.1-1.6 3.4-1.6 2.3 0 4.1 1.8 4.1 4.1 0 2.8-2.5 5.1-6.4 8.6L8 14.8z"/></svg>';

function markerElement(g: Group, index: number, favorites: ReadonlySet<string>) {
  // Yttre element positioneras av MapLibre (via transform) och får därför inte animeras.
  // All animation sker på det inre elementet.
  const el = document.createElement("div");
  el.className = "lm-marker";
  el.dataset.ids = g.items.map((i) => i.id).join(",");
  el.title = g.items[0].gatuadress;
  const inner = document.createElement("div");
  inner.className = `lm-marker__inner${g.hasNew ? " lm-marker--new" : ""}`;
  inner.style.setProperty("--delay", `${Math.min(index, 60) * 12}ms`);
  inner.innerHTML = `
    <span class="lm-marker__halo"></span>
    <span class="lm-marker__pin">${g.items.length > 1 ? `<span class="lm-marker__count">${g.items.length}</span>` : ""}</span>
    ${g.items.some((i) => favorites.has(i.id)) ? `<span class="lm-marker__fav">${HEART_SVG}</span>` : ""}
  `;
  el.appendChild(inner);
  return el;
}

/** Kartans synliga utsnitt, i grader, och kameran som gav det. */
export interface MapBounds {
  west: number;
  south: number;
  east: number;
  north: number;
  center: [number, number];
  zoom: number;
}

export function ListingsMap({
  points,
  market,
  userYears = null,
  sticky = false,
  belowMap,
  footer,
  onBoundsChange,
  initialView,
  onOpenListing,
}: {
  points: MapPoint[];
  /** Förmedlingen som visas; dess stad är kartans utgångsläge */
  market: Market;
  userYears?: number | null;
  sticky?: boolean;
  /** Renderas inuti samma fastnaglade behållare, direkt under kartan (filtret). */
  belowMap?: React.ReactNode;
  /** Renderas inuti samma fastnaglade behållare, sist (sorteringen). */
  footer?: React.ReactNode;
  /** Anropas när kartan flyttats eller zoomats, så listan kan följa utsnittet. */
  onBoundsChange?: (bounds: MapBounds) => void;
  /**
   * Kameran att öppna i, i stället för att rama in annonserna. Används när man
   * kommer tillbaka till listan från en annons och ska stå där man stod.
   */
  initialView?: { center: [number, number]; zoom: number } | null;
  /** Anropas precis innan en annons öppnas från popupen. */
  onOpenListing?: (id: string) => void;
}) {
  const theme = useResolvedTheme();
  const { lat, lng } = marketInfo(market).center;
  const center: [number, number] = [lng, lat];
  // Via ref, så att kartan inte byggs om när föräldern får en ny callback.
  const onBoundsRef = useRef(onBoundsChange);
  useEffect(() => {
    onBoundsRef.current = onBoundsChange;
  }, [onBoundsChange]);
  // Via ref av samma skäl. Kartan skapas först när webbläsaren är ledig, och då
  // har listan hunnit läsa in ett sparat utsnitt.
  const initialViewRef = useRef(initialView);
  const onOpenRef = useRef(onOpenListing);
  useEffect(() => {
    initialViewRef.current = initialView;
    onOpenRef.current = onOpenListing;
  }, [initialView, onOpenListing]);
  const router = useRouter();
  const t = useTranslations("listings.map");
  const tChance = useTranslations("chance");
  const tListing = useTranslations("listings");
  const tFav = useTranslations("favorites");
  const locale = useLocale() as Locale;
  const { hovered, setHovered, favorites } = useHoveredListing();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  /**
   * Ramen kartan senast ställdes in på. `points` byter identitet varje gång ett
   * hjärta klickas i, och utan den här spärren hade kameran hoppat tillbaka till
   * helhetsbilden mitt i att man tittade på ett kvarter.
   */
  const framedRef = useRef("");
  /**
   * Favoriterna som de ser ut just nu. Markörerna byggs inte om när man
   * favoritmarkerar, så popupen och nyskapade markörer läser hjärtat härifrån i
   * stället för ur `points` – låg favoritläget i `points` byttes hela markörlagret
   * ut vid varje hjärtklick, alla 1 500.
   */
  const favoritesRef = useRef(favorites);
  const [ready, setReady] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // Manuellt invikt: bara rubrikraden syns. Skilt från `expanded`, som styr höjden
  // på den utfällda kartan.
  const [collapsed, setCollapsed] = useState(false);
  const [failed, setFailed] = useState(false);
  // Medan filtret är utfällt fastnar panelen inte alls (se SuspendStickyContext):
  // formuläret är högre än skärmen och ska gå att scrolla igenom som vanligt.
  const [suspended, setSuspended] = useState(false);
  const stuck = sticky && !expanded && !suspended;
  // Är kartan just nu fastnaglad (scrollad förbi sin plats i flödet)? Mäts med en
  // sentinel ovanför kortet, så att vi slipper läsa positioner under scroll.
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [stuckNow, setStuckNow] = useState(false);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !stuck) return;
    // Hysteres: fäst först när hela sentinelen passerat toppen, släpp först när
    // den är helt tillbaka i bild. Bandet däremellan gör att små scrollryck inte
    // kan flippa läget fram och tillbaka.
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting && e.boundingClientRect.top < 0) setStuckNow(true);
        else if (e.intersectionRatio >= 0.99) setStuckNow(false);
      },
      { threshold: [0, 1] },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      // Sentinelen försvinner när panelen inte kan fastna. Utan nollställningen
      // låg ett gammalt "fastnaglad" kvar, och nästa gång panelen kunde fastna
      // ritades den en bildruta i fel läge.
      setStuckNow(false);
    };
  }, [stuck]);
  /** Panelen ligger uppe i toppen: raka hörn där delarna möts, kompaktare höjd. */
  const pinned = stuck && stuckNow;
  // Kartans rubrikrad krymper när panelen fastnat, på samma sätt och till samma
  // höjd som filterraden under den, så att de två ser ut som en panel. Förut
  // krympte den bara på mobil, och då på ett eget sätt. Den döljs inte: en dold rad
  // tar med sig överblicken och förstora-knappen, och en dold rad med en
  // fokuserbar knapp i är dessutom otillgänglig (aria-hidden på fokus).
  const compactHeader = pinned;

  // Blocket behåller sin plats i sidans flöde medan det sitter fast. När det
  // fastnar blir det lägre – rubrikraden kompaktare, marginalen under filtret
  // borta – och eftersom det ligger i flödet flyttade allt under det uppåt: listan
  // ryckte till precis när man scrollade förbi. Fälldes filtret ut medan blocket
  // satt fast knuffades listan i stället nedåt.
  //
  // Nu mäts höjden medan blocket ligger på sin plats, och så länge det sitter fast
  // jämnar marginalen under ut skillnaden: krymper det fylls platsen upp, växer
  // det äter marginalen upp tillväxten (negativt), och blocket lägger sig över
  // listan i stället för att flytta den. Stilen skrivs direkt på elementet från en
  // ResizeObserver, eftersom höjden ändras bildruta för bildruta under övergången
  // och en React-rendering per bildruta vore onödigt dyrt.
  //
  // **Undantag: det som fälls ihop.** Filtret är utfällt från början när det finns
  // aktiva filter, och då mättes hela formuläret in i den naturliga höjden. När
  // det sedan krympte – till sin maxhöjd när panelen fastnade, eller till noll när
  // det fälldes ihop efter en sökning – fyllde marginalen upp hela dess plats, och
  // träffarna hamnade en skärmhöjd längre ned under ett tomrum. Delar som kan
  // fällas ihop märks därför med `data-sticky-collapsible`, och krymper en sådan
  // del medan panelen sitter fast släpps dess plats: listan följer med upp. Växer
  // den igen hålls platsen inte, utan panelen lägger sig över listan som förut.
  const stickyRef = useRef<HTMLDivElement>(null);
  const natural = useRef({ height: 0, margin: 0 });
  /** Höjden på varje hopfällbar del när den naturliga höjden mättes. */
  const collapsibleHeights = useRef(new WeakMap<Element, number>());
  // Layout-effekt: den måste köra innan webbläsaren ritar första bildrutan i nytt
  // läge. Med en vanlig effekt hann den gamla observern mäta en bildruta av
  // övergången och spara den som "naturlig" höjd.
  useLayoutEffect(() => {
    const el = stickyRef.current;
    if (!el || !stuck) return;
    const sync = () => {
      const parts = el.querySelectorAll<HTMLElement>("[data-sticky-collapsible]");
      if (!pinned) {
        el.style.marginBottom = "";
        natural.current = { height: el.offsetHeight, margin: parseFloat(getComputedStyle(el).marginBottom) || 0 };
        for (const part of parts) collapsibleHeights.current.set(part, part.offsetHeight);
      } else {
        for (const part of parts) {
          const h = part.offsetHeight;
          const before = collapsibleHeights.current.get(part) ?? 0;
          if (h < before) {
            natural.current.height -= before - h;
            collapsibleHeights.current.set(part, h);
          }
        }
        el.style.marginBottom = `${natural.current.margin + natural.current.height - el.offsetHeight}px`;
      }
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => {
      ro.disconnect();
      el.style.marginBottom = "";
    };
  }, [stuck, pinned]);
  // **Scroll anchoring stängs av** på sidan. Chrome och Firefox
  // håller annars det synliga innehållet still när något ovanför ändrar höjd, genom
  // att flytta scrollpositionen: när panelen släppte filtrets plats scrollade
  // webbläsaren upp lika mycket, och listan stod kvar under samma tomrum (uppmätt i
  // Chromium: scrollY 700 → 100, listan orörd). Marginalen ovan sköter redan det
  // anchoring är till för, och de två motverkade varandra. Det måste sättas på
  // `<html>`: på listan ensam valdes sidfoten som ankare när träffarna var få.
  useEffect(() => {
    if (!sticky) return;
    const root = document.documentElement;
    const before = root.style.overflowAnchor;
    root.style.overflowAnchor = "none";
    return () => {
      root.style.overflowAnchor = before;
    };
  }, [sticky]);

  // Tillbaka till panelens plats i flödet: kartan, filtret och sorteringen i sin
  // vanliga form, med träffarna direkt under. Görs bara om panelens början har
  // scrollat förbi; syns den redan står sidan still. Fastnaglad räknas platsen från
  // sentinelen, eftersom panelen själv då ligger i toppen och inte där den hör hemma.
  // Menyn kommer tillbaka när man scrollar uppåt, därför räknas dess höjd in.
  const scrollToPanel = useCallback(() => {
    const anchor = pinned ? sentinelRef.current : stickyRef.current;
    if (!anchor) return;
    const nav = document.querySelector("header")?.offsetHeight ?? 0;
    const rectTop = anchor.getBoundingClientRect().top;
    if (!pinned && rectTop >= nav) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: Math.max(0, rectTop + window.scrollY - nav - 12), behavior: smooth ? "smooth" : "auto" });
  }, [pinned]);
  // Fälls filtret ut medan panelen sitter fast släpper panelen, och hamnar på sin
  // plats i flödet – oftast långt ovanför skärmen. Sidan följer med upp, så att
  // formuläret syns. Layout-effekt: körs när panelen redan ligger i flödet, så att
  // positionen som läses är den rätta.
  useLayoutEffect(() => {
    if (suspended) scrollToPanel();
  }, [suspended, scrollToPanel]);
  const toggleCollapsed = () => {
    setCollapsed((v) => !v);
    if (!collapsed) setExpanded(false);
  };

  // Initiera kartan en gång
  useEffect(() => {
    let cancelled = false;
    let map: MapLibreMap | undefined;
    (async () => {
      try {
        await whenIdle();
        if (cancelled) return;
        const maplibregl = await loadMapLibre();
        if (cancelled || !containerRef.current) return;
        const m = new maplibregl.Map({
          container: containerRef.current,
          // Läses ur DOM här i stället för från propsen: kartan skapas en gång,
          // och ett tema-beroende hade byggt om hela kartan vid varje byte.
          style: STYLE_URLS[document.documentElement.dataset.theme === "dark" ? "dark" : "light"],
          center: initialViewRef.current?.center ?? center,
          zoom: initialViewRef.current?.zoom ?? 9,
          attributionControl: { compact: true },
          cooperativeGestures: true,
        });
        map = m;
        // Körs både vid första laddningen och efter varje setStyle.
        m.on("styledata", () => tuneDarkStyle(m));
        // MapLibre fäller ut attributionen första gången den blir kompakt. Vi vill
        // ha den invikt; ⓘ-knappen fäller ut den. Klassen läggs bara till en gång,
        // så den kommer inte tillbaka vid omritning.
        m.once("load", () => {
          const attrib = containerRef.current?.querySelector(".maplibregl-ctrl-attrib");
          attrib?.classList.remove("maplibregl-compact-show");
          attrib?.removeAttribute("open");
        });
        m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
        m.addControl(new maplibregl.FullscreenControl(), "top-right");
        m.on("load", () => {
          if (!cancelled) setReady(true);
        });
        // Rapportera utsnittet när kartan stannat. `moveend` täcker både panorering,
        // zoom och den inledande inramningen av annonserna.
        m.on("moveend", () => {
          if (cancelled) return;
          const b = m.getBounds();
          const c = m.getCenter();
          onBoundsRef.current?.({
            west: b.getWest(),
            south: b.getSouth(),
            east: b.getEast(),
            north: b.getNorth(),
            center: [c.lng, c.lat],
            zoom: m.getZoom(),
          });
        });
        m.on("error", (e) => {
          if (!m.loaded()) {
            console.error("[karta]", e.error);
            setFailed(true);
          }
        });
        mapRef.current = m;
        if (process.env.NODE_ENV !== "production") (window as unknown as { __hittaLyanMap?: MapLibreMap }).__hittaLyanMap = m;
      } catch (e) {
        console.error("[karta]", e);
        setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map?.remove();
      mapRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- kartan skapas en gång; byte av förmedling flyttar kameran i effekten nedan i stället för att bygga om kartan
  }, []);

  /**
   * Popupens rader är vanliga <a> i en HTML-sträng, och hade gett en hel
   * sidladdning. Klicken fångas här och blir en navigering i appen, som ett kort
   * i listan – och listan får spara var man stod innan sidan byts.
   */
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a.lm-popup__row");
      if (!(a instanceof HTMLAnchorElement)) return;
      e.preventDefault();
      if (a.dataset.listingId) onOpenRef.current?.(a.dataset.listingId);
      router.push(a.getAttribute("href")!);
    };
    el.addEventListener("click", onClick);
    return () => el.removeEventListener("click", onClick);
  }, [router]);

  // Uppdatera markörer när annonserna ändras (nytt filter)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    let cancelled = false;
    (async () => {
      const maplibregl = await loadMapLibre();
      if (cancelled) return;
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];

      const groups = groupPoints(points);
      groups.forEach((g, i) => {
        const html = () =>
          popupHtml(
            g,
            userYears,
            {
              more: (n) => t("popupMore", { count: n }),
              isNew: t("popupNew"),
              newBuild: tListing("tags.nyproduktion"),
              chanceLabel: (level) => tChance(`${level}.label`),
              chanceTitle: (q1, q3) => t("popupChanceTitle", { q1, q3 }),
              averageTitle: (years) => t("popupAverageTitle", { years }),
              applicants: (count) => tListing("card.applicants", { count }),
              favorite: tFav("title"),
              etAl: t("etAl"),
              locale,
            },
            favoritesRef.current,
          );
        const popup = new maplibregl.Popup({ offset: 22, maxWidth: "320px", closeButton: false }).setHTML(html());
        // En öppnad popup markerar sin markör på samma sätt som hover i listan,
        // så den blir blå och hamnar överst i stapelordningen. Innehållet byggs om
        // vid varje öppning, så hjärtat stämmer även om man favoritmarkerat sedan
        // markörerna skapades.
        popup.on("open", () => {
          popup.setHTML(html());
          setHovered(g.items[0].id);
        });
        popup.on("close", () => setHovered(null));
        const marker = new maplibregl.Marker({ element: markerElement(g, i, favoritesRef.current), anchor: "bottom" })
          .setLngLat([g.lng, g.lat])
          .setPopup(popup)
          .addTo(map);
        markersRef.current.push(marker);
      });

      // Kartan öppnar utzoomad nog att hela annonsområdet syns – också när det är
      // en hel landsände. Enstaka annonser långt bort får alltså zooma ut kartan:
      // ligger de utanför rutan döljs de även i listan, som följer utsnittet.
      const area = groups.length > 0 ? fitArea(groups) : null;
      const frame = area ? area.flat().join(",") : "tom";
      if (framedRef.current !== frame) {
        const first = framedRef.current === "";
        framedRef.current = frame;
        if (first && initialViewRef.current) {
          // Tillbaka från en annons: kartan skapades redan i det sparade utsnittet.
        } else if (area) {
          // Marginalen måste rymmas i behållaren. Kartan är bara 176 px hög i
          // fällt läge på mobil, och 48 px runt om hade ätit upp hela höjden.
          const el = map.getContainer();
          const padding = Math.max(8, Math.min(48, Math.floor(Math.min(el.clientWidth, el.clientHeight) / 6)));
          map.fitBounds(area, { padding, maxZoom: 15, duration: 900, essential: true });
        } else {
          map.easeTo({ center, zoom: 9, duration: 600 });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- översättarna är stabila per språk, locale räcker som beroende
  }, [points, ready, userYears, locale, market]);

  /**
   * Håll favorithjärtat i synk när man klickar i hjärtat på ett kort. Markörerna
   * byggs inte om – de kan vara upp till 1 500 – utan hjärtat läggs till eller tas
   * bort på just de markörer det gäller.
   */
  useEffect(() => {
    favoritesRef.current = favorites;
    const container = containerRef.current;
    if (!container) return;
    container.querySelectorAll<HTMLElement>(".lm-marker").forEach((m) => {
      const ids = (m.dataset.ids ?? "").split(",");
      const on = ids.some((id) => favorites.has(id));
      const existing = m.querySelector(".lm-marker__fav");
      if (on === !!existing) return;
      if (on) {
        const badge = document.createElement("span");
        badge.className = "lm-marker__fav";
        badge.innerHTML = HEART_SVG;
        m.querySelector(".lm-marker__inner")?.appendChild(badge);
      } else {
        existing!.remove();
      }
    });
  }, [favorites, points, ready]);

  // Byt kartstil när läget ändras. Markörerna är egna DOM-element och överlever
  // setStyle, så de behöver inte byggas om.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    map.setStyle(STYLE_URLS[theme]);
  }, [theme, ready]);

  // Markera markören för det kort som hovras i listan
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const markers = container.querySelectorAll<HTMLElement>(".lm-marker");
    markers.forEach((m) => {
      const ids = (m.dataset.ids ?? "").split(",");
      m.classList.toggle("lm-marker--active", hovered != null && ids.includes(String(hovered)));
    });
  }, [hovered, points, ready]);

  // Låt kartan räkna om sin storlek när höjden ändras
  useEffect(() => {
    const t = setTimeout(() => mapRef.current?.resize(), 320);
    return () => clearTimeout(t);
  }, [expanded, stuck]);

  const buildings = groupPoints(points).length;
  const hasNew = points.some((p) => p.isNew);

  return (
    <>
      {/* Sentinel: när den scrollat ovanför skärmen är panelen fastnaglad. Höjden
          ger hysteres (se observern ovan) och den negativa marginalen gör den
          layoutneutral. */}
      {stuck && <div ref={sentinelRef} aria-hidden className="h-10 -mb-10" />}
    <div
      ref={stickyRef}
      // Listan läser panelens höjd härifrån vid sidbyte (listings-browser.tsx).
      data-listings-panel
      className={`${stuck ? "sticky top-0 z-20 will-change-transform transition-transform duration-300 ease-out motion-reduce:transition-none" : ""}`}
      // Fastnaglad karta ligger på top 0 och skjuts ned med en transform (GPU, inget
      // layoutarbete) så mycket som menyn är hög, i stället för att animera top.
      style={stuck && stuckNow ? { transform: "translateY(var(--nav-h, 0px))" } : undefined}
    >
      <StickyPanelProvider value={pinned}>
      <RevealResultsProvider value={scrollToPanel}>
      <SuspendStickyProvider value={setSuspended}>
      {/* Raka hörn i topp: annars syns listan som scrollar bakom genom rundningarna.
          Inline-stil, eftersom den måste vinna över `rounded-2xl` i .card oavsett
          hur Tailwind sorterar klasserna. */}
      <div
        className="card overflow-hidden transition-[border-radius] duration-200 ease-out motion-reduce:transition-none"
        style={pinned ? { borderRadius: 0 } : undefined}
      >
      {/* Pilen i mitten från sm, längst till höger på mobil (ROW_GRID), rakt
          över filtrets pil. Hela raden fäller in och ut – en generös tryckyta på mobil. Pilen inuti är
          den tangentbordsnåbara kontrollen; raden är en ren pekargenväg. */}
      <div
        onClick={toggleCollapsed}
        className={`${ROW_GRID} cursor-pointer items-center overflow-hidden transition-[padding] duration-200 ease-out motion-reduce:transition-none ${
          compactHeader ? "px-3 py-1.5" : "px-4 py-3 sm:px-5"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2 justify-self-start text-sm font-semibold">
          <MapPin className="size-4 shrink-0 text-accent" />
          {t("title")}
          <span className="truncate font-normal text-muted">
            {/* Mobilen har inte plats för hela sammanfattningen utan att texten
                lägger sig över pilen i mitten. */}
            <span className="sm:hidden">· {t("summaryShort", { listings: points.length })}</span>
            <span className="hidden sm:inline">
              · {t("summary", { listings: points.length, buildings })}
              {points.length > MAX_MARKERS && t("showing", { max: MAX_MARKERS })}
            </span>
          </span>
        </div>
        <CollapseToggle
          expanded={!collapsed}
          onToggle={toggleCollapsed}
          label={collapsed ? t("unfold") : t("fold")}
          compact={compactHeader}
          className={ROW_TOGGLE}
        />
        <div className="flex shrink-0 items-center gap-1 justify-self-end">
          {/* Dold på mobil: där räcker MapLibres egen fullskärmsknapp i kartan,
              och raden blir trång med tre kontroller. */}
          {!collapsed && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExpanded(!expanded);
              }}
              // Samma mått som "Bevaka detta filter" i filterraden – genomskinlig kant
              // i stället för ingen, så att raderna blir exakt lika höga.
              className="btn-ghost hidden border border-transparent px-3 py-1.5 text-xs sm:inline-flex"
              title={expanded ? t("smaller") : t("larger")}
            >
              {expanded ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
              <span className="hidden sm:inline">{expanded ? t("smaller") : t("larger")}</span>
            </button>
          )}
        </div>
      </div>
      <div
        data-sticky-collapsible
        // overflow-hidden: ihopfälld är rutan noll hög, och utan klippning lägger sig
        // teckenförklaringen (förankrad i underkanten) ovanpå rubrikraden.
        className={`relative overflow-hidden bg-canvas transition-[height] duration-300 ease-out ${
          collapsed ? "h-0 border-t-0" : `border-t border-line ${expanded ? "h-[70vh] min-h-[420px]" : "h-44 sm:h-72"}`
        }`}
      >
        <div ref={containerRef} className="h-full w-full" style={{ position: "absolute", inset: 0 }} />
        {!ready && !failed && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-muted">
            <span className="chip animate-pulse">{t("loading")}</span>
          </div>
        )}
        {failed && (
          <div className="absolute inset-0 grid place-items-center text-sm text-muted">{t("failed")}</div>
        )}
        {/* Teckenförklaring. Visas bara när det finns nya annonser: utan dem är alla
            nålar gröna och det finns ingen skillnad att förklara (utloggade ser bara
            annonser äldre än ett dygn). Ligger nere till vänster, där MapLibre inte
            har några egna kontroller. */}
        {ready && !failed && hasNew && (
          <div className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-3 rounded-lg border border-line bg-surface/90 px-2 py-1 text-[11px] text-muted shadow-sm">
            <span className="flex items-center gap-1.5">
              <span className="lm-legend__dot lm-legend__dot--new" aria-hidden />
              {t("legendNew")}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="lm-legend__dot" aria-hidden />
              {t("legendOld")}
            </span>
          </div>
        )}
      </div>
      </div>
      {belowMap && (
        // Kartan ligger överst och filtret direkt under. Eget avstånd i normalläge;
        // fastnaglat ska kartan och filtret sitta ihop. Marginalen tonas med samma
        // längd som paddingarna, annars snäpper glappet igen direkt medan resten
        // fortfarande glider.
        <div className={`transition-[margin] duration-200 ease-out motion-reduce:transition-none ${pinned ? "mt-0" : "mt-6"}`}>
          {belowMap}
        </div>
      )}
      {footer && (
        <div
          // Fastnaglat blir kartan och sorteringen en panel: rak överkant mot
          // skärmkanten, mjuk underkant där listan scrollar förbi under.
          className={`border border-t-0 bg-canvas transition-[padding,border-radius,border-color] duration-200 ease-out motion-reduce:transition-none ${
            pinned
              ? "rounded-b-2xl border-line px-3 py-1.5 [&_.chip]:py-0.5 [&_.chip]:text-[11px]"
              : "border-transparent pt-4"
          }`}
        >
          {footer}
        </div>
      )}
      </SuspendStickyProvider>
      </RevealResultsProvider>
      </StickyPanelProvider>
    </div>
    </>
  );
}
