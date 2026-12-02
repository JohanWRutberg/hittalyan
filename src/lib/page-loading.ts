"use client";

import { useEffect } from "react";

/**
 * Om något på sidan laddar just nu, för laddningshuset (`GlobalPageLoader`).
 *
 * Allt som kan ta tid – sidbyten, sökningar, byte av förmedling eller språk, en
 * hämtning i adminportalen – säger till här i stället för att rita ett eget
 * laddningskort. Då finns det bara ett kort, mitt på skärmen, och det står kvar
 * utan att blinka när en laddning tar över efter en annan (klicket på en länk
 * följs av sidans `loading.tsx`, som följs av sidan själv).
 *
 * Varje laddning får en egen post och ett eget avslut, så att två samtidiga inte
 * kan avsluta varandra. Den senast påbörjade bestämmer texten.
 */

export interface PageLoadingState {
  /** Text under huset, eller tom för standardtexten ("Laddar…"). */
  label: string;
}

let entries: { id: number; label: string }[] = [];
let nextId = 1;
let snapshot: PageLoadingState | null = null;
const listeners = new Set<() => void>();

function emit() {
  const last = entries.at(-1);
  snapshot = last ? { label: last.label } : null;
  for (const l of listeners) l();
}

/** Påbörjar en laddning. Anropa det returnerade avslutet när den är klar (fler anrop gör inget). */
export function beginPageLoading(label = ""): () => void {
  const id = nextId++;
  entries = [...entries, { id, label }];
  emit();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    entries = entries.filter((e) => e.id !== id);
    emit();
  };
}

export function subscribePageLoading(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export const pageLoadingSnapshot = () => snapshot;
export const pageLoadingServerSnapshot = () => null;

/** Visar laddningshuset så länge `active` är sant. */
export function usePageLoading(active: boolean, label = "") {
  useEffect(() => (active ? beginPageLoading(label) : undefined), [active, label]);
}
