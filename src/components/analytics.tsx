"use client";

import Script from "next/script";
import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { consentServerSnapshot, readConsent, subscribeConsent } from "@/lib/consent";
import { dropPendingEvents, flushPendingEvents } from "@/lib/analytics";

type Gtag = (...args: unknown[]) => void;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: Gtag;
  }
}

/**
 * Lägger upp gtag-kön direkt, utan att vänta på Googles skript. Anropen hamnar i
 * `dataLayer` och tas om hand när gtag.js laddats. Förut skickades sidvisningen
 * innan skriptet fanns, och då försvann alltid den första – landningssidan
 * räknades aldrig, varken vid ett nytt ja eller för återkommande besökare.
 *
 * Första sidvisningen skickas av `config`, inte av oss. Taggen skickar den ändå:
 * sedan Google gjorde om taggen till en Tag Manager-behållare struntar den i
 * `send_page_view: false`, och med en egen sidvisning till räknades varje
 * landningssida två gånger – den ena med hela frågesträngen. Därför får `config`
 * den rensade adressen i stället.
 */
function initGtag(gaId: string) {
  window.dataLayer = window.dataLayer || [];
  // gtag.js kräver själva arguments-objektet, inte en vanlig array.
  window.gtag = function gtag() {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  };
  const gtag = window.gtag;
  const location = currentLocation();
  // Samtycket gäller statistik, inget annat: allt som rör annonser är avslaget.
  gtag("consent", "default", {
    analytics_storage: "granted",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
  // "set" gäller även GA:s egna händelser (scroll, utgående klick), som
  // annars läser adressen med frågesträng ur document.location.
  gtag("set", location);
  gtag("js", new Date());
  gtag("config", gaId, location);
}

/**
 * Adressen som skickas till Google, utan frågesträng utöver kampanjparametrar.
 * Frågesträngen bär användarens sökfilter, Stripes `session_id` efter köp och
 * nyckeln i Instagram-granskningens länk (`?t=`), som ensam ger rätt att publicera.
 * Inget av det ska till Google, och ansvarsfriskrivningen lovar att sökningar
 * inte skickas. `utm_*` och `gclid` behålls: utan dem syns inte varifrån besöken kommer.
 */
function cleanLocation(): string {
  const url = new URL(window.location.href);
  for (const key of [...url.searchParams.keys()]) {
    if (!key.startsWith("utm_") && key !== "gclid") url.searchParams.delete(key);
  }
  url.hash = "";
  return url.toString();
}

function currentLocation() {
  return { page_location: cleanLocation(), page_title: document.title };
}

/** Googles egen avstängning: gtag skickar ingenting medan flaggan är satt. */
function setDisabled(gaId: string, disabled: boolean) {
  (window as unknown as Record<string, unknown>)[`ga-disable-${gaId}`] = disabled;
}

/**
 * Tar bort GA:s cookies (`_ga`, `_ga_<id>`). De sätts på den översta domänen
 * (`.hittalyan.se`), så varje nivå av värdnamnet prövas.
 */
function removeGaCookies() {
  const names = document.cookie
    .split(";")
    .map((c) => c.split("=")[0].trim())
    .filter((n) => n === "_ga" || n.startsWith("_ga_"));
  if (names.length === 0) return;
  const parts = window.location.hostname.split(".");
  const domains = [""];
  for (let i = 0; i < parts.length - 1; i++) domains.push(`; domain=.${parts.slice(i).join(".")}`);
  for (const name of names) {
    for (const domain of domains) document.cookie = `${name}=; Max-Age=0; path=/${domain}`;
  }
}

/**
 * Google Analytics, som laddas **först efter samtycke**. Ingen skripttagg och
 * inga cookies innan dess. Saknas NEXT_PUBLIC_GA_ID händer ingenting alls, vilket
 * gör att sajten kan köras utan mätning tills kontot är på plats.
 */
export function Analytics({ gaId }: { gaId?: string }) {
  const consent = useSyncExternalStore(subscribeConsent, readConsent, consentServerSnapshot);
  const granted = consent === "granted";
  const pathname = usePathname();

  // App Router byter sida utan omladdning, så sidvisningar måste skickas manuellt.
  // Bara när sökvägen byts, inte frågesträngen: listan skriver in den sparade
  // sökningen med replaceState, och då räknades /lagenheter två gånger.
  useEffect(() => {
    if (!gaId || !granted) return;
    // Första gången skickar config sidvisningen (se initGtag).
    if (!window.gtag) {
      initGtag(gaId);
    } else {
      const gtag = window.gtag;
      setDisabled(gaId, false);
      gtag("consent", "update", { analytics_storage: "granted" });
      const location = currentLocation();
      gtag("set", location);
      gtag("event", "page_view", location);
    }
    // sign_up och purchase som kom innan gtag fanns eller innan svaret i rutan.
    flushPendingEvents();
  }, [gaId, granted, pathname]);

  // Ett nej, eller ett ja som tas tillbaka under Cookieinställningar, ska gälla
  // direkt och inte först vid nästa omladdning: gtag.js finns redan i sidan.
  useEffect(() => {
    if (!gaId || granted) return;
    // Bara ett nej kastar kön; utan svar kan det fortfarande bli ett ja.
    if (consent === "denied") dropPendingEvents();
    if (window.gtag) {
      window.gtag("consent", "update", { analytics_storage: "denied" });
      setDisabled(gaId, true);
    }
    removeGaCookies();
  }, [gaId, granted, consent]);

  if (!gaId || !granted) return null;

  return <Script src={`https://www.googletagmanager.com/gtag/js?id=${gaId}`} strategy="afterInteractive" />;
}
