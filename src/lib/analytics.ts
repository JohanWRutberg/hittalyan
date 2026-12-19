"use client";

import { readConsent } from "@/lib/consent";

/**
 * Händelser till Google Analytics utöver sidvisningar: `sign_up` och `purchase`.
 * Poängen är att se *varifrån* konton och köp kommer – antalet finns redan i
 * databasen och i Stripe, och GA ser bara dem som sagt ja i cookierutan.
 *
 * Händelser som kommer innan gtag startats läggs i kö. Tacket efter köp ritas
 * före `Analytics` i rotlayouten, så dess effekt körs först, och köpet hade
 * annars försvunnit. Kön töms när gtag startas eller samtycket ges, och kastas
 * vid ett nej. Inga personuppgifter skickas, bara plan och belopp.
 */

type EventParams = Record<string, unknown>;

let pending: [string, EventParams][] = [];

export function trackEvent(name: string, params: EventParams = {}) {
  const consent = readConsent();
  if (consent === "denied") return;
  if (consent === "granted" && window.gtag) {
    window.gtag("event", name, params);
    return;
  }
  // Inget svar ännu, eller gtag har inte startat: skickas om och när det blir ett ja.
  pending.push([name, params]);
}

/** Anropas av `Analytics` när gtag är startat och samtycket är ja. */
export function flushPendingEvents() {
  if (!window.gtag) return;
  for (const [name, params] of pending) window.gtag("event", name, params);
  pending = [];
}

/** Anropas av `Analytics` vid ett nej: det som väntade ska inte skickas senare. */
export function dropPendingEvents() {
  pending = [];
}
