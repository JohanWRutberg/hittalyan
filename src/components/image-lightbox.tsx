"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useTranslations } from "next-intl";

/**
 * Förstoring av en annons bilder.
 *
 * Två lägen, av samma skäl som resten av gränssnittet har två: på skrivbordet är
 * en modal med bilden hel och luft runt om det stilrena valet, medan en telefon
 * inte har någon luft att ge bort. Där tar bilden hela skärmen.
 *
 * **På telefonen täcker bilden skärmen**, och det som inte får plats panoreras
 * fram. Bilderna är nästan alltid liggande: står telefonen upp fyller bilden
 * skärmens höjd och panoreras i sidled, ligger den ned fyller bilden bredden och
 * panoreras i höjdled. Att i stället passa in hela bilden hade gett ett frimärke
 * mellan två svarta fält. Bilden öppnas centrerad, så man börjar mitt i motivet.
 *
 * Panoreringen är vanlig scroll och inte drag med pekarhändelser: det ger
 * tröghet, studs och kinetik gratis, precis som resten av systemet beter sig.
 *
 * **Bilden byts bara när man vill det**: med pilarna, piltangenterna, eller en
 * hård svepning som börjar när bilden redan står vid kanten åt det hållet. Att
 * panorera fram till kanten byter aldrig bild – inte heller när trögheten bär
 * bilden ända dit. Förut gjorde den det, eftersom panoreringen bubblade upp till
 * kortets bildspel (se `listing-images.tsx`), som tolkade den som en svepning.
 *
 * Renderas i en portal till `document.body`. Korten är `motion.div` med
 * `transform`, och ett transformerat föräldraelement gör `position: fixed`
 * relativt kortet i stället för fönstret – modalen hade hamnat inuti kortet.
 * React skickar ändå händelserna vidare genom portalen till komponenterna runt
 * omkring, så de stoppas vid roten.
 */

/** Telefon: pekskärm med en kort sida under Tailwinds `sm`. En liggande telefon är bredare än `sm` men är fortfarande en telefon. */
const PHONE_QUERY = "(pointer: coarse) and (max-width: 639px), (pointer: coarse) and (max-height: 639px)";

/** En svepning som byter bild måste vara minst så här lång … */
const FLICK_MIN_PX = 50;
/** … och så här snabb (pixlar per millisekund). En lugn dragning panorerar bara. */
const FLICK_SPEED = 0.5;

function subscribePhone(onChange: () => void) {
  const mq = window.matchMedia(PHONE_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
const isPhone = () => window.matchMedia(PHONE_QUERY).matches;

/** Händelser som inte ska nå kortet bakom: se kommentaren ovan om portalen. */
const stop = (e: React.SyntheticEvent) => e.stopPropagation();

export function ImageLightbox({
  images,
  alt,
  index,
  onIndex,
  onClose,
}: {
  images: string[];
  alt: string;
  index: number;
  onIndex: (next: number) => void;
  onClose: () => void;
}) {
  const t = useTranslations("listings.card");
  const panRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const count = images.length;
  const src = images[index];
  const phone = useSyncExternalStore(subscribePhone, isPhone, () => false);

  // Bildens storlek när den täcker skärmen. Räknas fram ur bildens egna mått,
  // som finns först när den laddat, och gäller bara den bild den räknades för.
  const [cover, setCover] = useState<{ src: string; w: number; h: number } | null>(null);
  const size = phone && cover?.src === src ? cover : null;

  const go = useCallback(
    (delta: number) => onIndex((index + delta + count) % count),
    [count, index, onIndex],
  );

  /** Täck skärmen: skala bilden så att den fyller både bredd och höjd. */
  const fit = useCallback(() => {
    const img = imgRef.current;
    const box = panRef.current;
    if (!img || !box || !img.naturalWidth) return;
    const scale = Math.max(box.clientWidth / img.naturalWidth, box.clientHeight / img.naturalHeight);
    setCover({ src: img.getAttribute("src") ?? "", w: Math.ceil(img.naturalWidth * scale), h: Math.ceil(img.naturalHeight * scale) });
  }, []);

  // Sidan bakom ska inte kunna scrollas medan bilden är uppe.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  // Tangentbordet: piltangenter byter bild, Escape stänger.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && count > 1) go(-1);
      else if (e.key === "ArrowRight" && count > 1) go(1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [count, go, onClose]);

  /*
   * Fokus flyttas in i modalen, så att tabb fortsätter bland dess knappar och
   * inte bland korten bakom. Fokus läggs på själva dialogen och inte på krysset:
   * en knapp som får fokus programmatiskt ritar sin fokusring direkt, och en
   * markerad knapp innan man rört tangentbordet ser ut som ett misstag. När
   * modalen stängs går fokus tillbaka dit det kom ifrån.
   */
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    rootRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  // Vänt på telefonen: räkna om storleken. En bild som redan låg i cachen kan
  // ha laddat innan `onLoad` kopplades in, så den mäts direkt också.
  useEffect(() => {
    if (imgRef.current?.complete) fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [fit, src]);

  // Ny bild eller ny storlek: börja i mitten. Före målningen, så att bilden inte
  // syns i hörnet först.
  useLayoutEffect(() => {
    const el = panRef.current;
    if (!el) return;
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
    el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
  }, [src, size?.w, size?.h, phone]);

  /*
   * Hård svepning. Den räknas bara om bilden **redan** stod vid kanten när
   * fingret sattes ned – då finns ingenting kvar att panorera åt det hållet, och
   * svepningen kan bara betyda "nästa bild". Pekarhändelser duger inte här:
   * webbläsaren avbryter dem (`pointercancel`) så fort den själv börjar scrolla.
   * Pekhändelserna fortsätter.
   */
  const swipe = useRef<{ x: number; y: number; t: number; atStart: boolean; atEnd: boolean } | null>(null);

  const onTouchStart = (e: React.TouchEvent) => {
    const el = panRef.current;
    // Två fingrar är en nypning, ingen svepning.
    if (!el || e.touches.length !== 1) {
      swipe.current = null;
      return;
    }
    const max = el.scrollWidth - el.clientWidth;
    const p = e.touches[0];
    swipe.current = { x: p.clientX, y: p.clientY, t: performance.now(), atStart: el.scrollLeft <= 1, atEnd: el.scrollLeft >= max - 1 };
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s || count < 2 || e.touches.length > 0) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - s.x;
    const dy = p.clientY - s.y;
    const speed = Math.abs(dx) / Math.max(1, performance.now() - s.t);
    if (Math.abs(dx) < FLICK_MIN_PX || Math.abs(dx) < 1.5 * Math.abs(dy) || speed < FLICK_SPEED) return;
    // Svep åt vänster = vill se det som ligger till höger.
    if (dx < 0 && s.atEnd) go(1);
    else if (dx > 0 && s.atStart) go(-1);
  };

  // Ingen kontroll av att vi står i webbläsaren behövs: komponenten renderas
  // först efter ett klick, alltså aldrig på servern.
  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      tabIndex={-1}
      onClick={stop}
      onPointerDown={stop}
      onPointerMove={stop}
      onPointerUp={stop}
      onPointerCancel={stop}
      onTouchStart={stop}
      onTouchEnd={stop}
      className={`fixed inset-0 z-50 outline-none animate-[lightbox-in_180ms_ease-out] ${phone ? "bg-black/95" : "bg-black/80"}`}
    >
      {/*
        Panoreringsytan. Centreringen ligger på det inre elementet och inte på
        scroll-behållaren med flit: `justify-content: center` på själva
        behållaren gör bildens vänstra del oåtkomlig när den svämmar över.

        Det inre elementet måste vara `w-max`/`h-max` och inte bara
        `min-w-full`. En vanlig blockruta blir lika stor som behållaren och växer
        **inte** med innehåll som svämmar över, så bilden hängde ut åt båda hållen
        medan scrollbredden bara räknade den ena halvan: de yttersta 255 pixlarna
        till vänster gick inte att nå. Med `w-max` blir rutan lika stor som
        bilden, och båda kanterna går att panorera fram.
      */}
      <div
        ref={panRef}
        onClick={(e) => {
          // Klick vid sidan av bilden stänger; klick på bilden gör det inte.
          if (e.target === e.currentTarget) onClose();
        }}
        onTouchStart={phone ? onTouchStart : undefined}
        onTouchEnd={phone ? onTouchEnd : undefined}
        className={`absolute inset-0 overscroll-contain ${phone ? "overflow-auto" : "overflow-hidden"}`}
      >
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className={phone ? "flex h-max min-h-full w-max min-w-full items-center justify-center" : "flex size-full items-center justify-center p-6 md:p-12"}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- medvetet: bilderna ligger färdigskalade hos förmedlingen, se listing-images.tsx */}
          <img
            ref={imgRef}
            key={src}
            src={src}
            alt={alt}
            decoding="async"
            onLoad={fit}
            draggable={false}
            style={size ? { width: size.w, height: size.h } : undefined}
            className={
              phone
                ? `max-w-none select-none ${size ? "" : "h-full w-auto"}`
                : "max-h-full max-w-full select-none rounded-2xl shadow-lift"
            }
          />
        </div>
      </div>

      {/* Överlägg: fast svart platta och vit text i båda lägena, som på korten –
          de ligger mot ett foto och inte mot gränssnittets yta. */}
      <button
        type="button"
        onClick={onClose}
        aria-label={t("closeImage")}
        className="absolute right-3 grid size-11 place-items-center rounded-full bg-black/55 text-white transition hover:bg-black/75"
        style={{ top: "max(0.75rem, env(safe-area-inset-top))" }}
      >
        <X className="size-5" />
      </button>

      {count > 1 && (
        <>
          <span
            className="pointer-events-none absolute left-3 inline-flex h-8 items-center rounded-full bg-black/55 px-3 text-xs font-medium text-white"
            style={{ top: "max(1.125rem, calc(env(safe-area-inset-top) + 0.375rem))" }}
          >
            {index + 1}/{count}
          </span>
          <Arrow side="left" label={t("prevImage")} onClick={() => go(-1)}>
            <ChevronLeft className="size-6" />
          </Arrow>
          <Arrow side="right" label={t("nextImage")} onClick={() => go(1)}>
            <ChevronRight className="size-6" />
          </Arrow>
        </>
      )}
    </div>,
    document.body,
  );
}

/**
 * Pilarna ligger fast i skärmens kant, inte i bildens: bilden kan vara större
 * än skärmen och flytta sig medan man panorerar, och en knapp som glider iväg
 * med motivet går inte att sikta på.
 */
function Arrow({
  side,
  label,
  onClick,
  children,
}: {
  side: "left" | "right";
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`absolute top-1/2 grid size-12 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white transition hover:bg-black/75 ${
        side === "left" ? "left-3" : "right-3"
      }`}
    >
      {children}
    </button>
  );
}
