"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { PageLoaderCard } from "@/components/building-loader";
import {
  beginPageLoading,
  pageLoadingServerSnapshot,
  pageLoadingSnapshot,
  subscribePageLoading,
  usePageLoading,
} from "@/lib/page-loading";

/** Längsta tid ett klick får hålla huset uppe, ifall navigeringen avbröts eller föll. */
const CLICK_TIMEOUT_MS = 20_000;

/**
 * Laddningshuset för hela sajten. Ligger en gång i rotlayouten.
 *
 * Visas när något har sagt till via `page-loading.ts`, och dessutom direkt vid
 * klick på en intern länk: alla sidor är dynamiska och varje sidbyte väntar på
 * servern, men bara de inloggade sidorna har en `loading.tsx` som syns direkt.
 * Från startsidan eller till inloggningen stod sidan förut bara still.
 *
 * Klicket släpps när adressen har bytts. Har målsidan en `loading.tsx` tar dess
 * `PageLoadingMarker` över i samma ögonblick, så huset står kvar tills sidan är
 * klar – i stället för att blinka bort mellan klicket och skelettet.
 */
export function GlobalPageLoader() {
  const t = useTranslations("common");
  const state = useSyncExternalStore(subscribePageLoading, pageLoadingSnapshot, pageLoadingServerSnapshot);
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const clicks = useRef<(() => void)[]>([]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement)) return;
      if ((a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      // Länken säger själv att klicket inte navigerar (annonskortets första tryck
      // på pekskärm, som bara markerar huset på kartan).
      if (a.hasAttribute("data-no-page-loader")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname.startsWith("/api/")) return;
      // Samma sida, eller bara ett ankare längre ned: ingen laddning.
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      const end = beginPageLoading();
      clicks.current.push(end);
      setTimeout(end, CLICK_TIMEOUT_MS);
    };
    // Capture: Next:s Link stoppar standardbeteendet i sin egen klickhanterare.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Adressen har bytts: klicken har gjort sitt.
  useEffect(() => {
    const pending = clicks.current;
    clicks.current = [];
    for (const end of pending) end();
  }, [pathname, search]);

  if (!state) return null;
  return createPortal(
    <div role="status" aria-live="polite">
      <PageLoaderCard label={state.label || t("loading")} />
    </div>,
    document.body,
  );
}

/**
 * Läggs i en `loading.tsx`: håller laddningshuset uppe så länge skelettet visas.
 * Renderar ingenting själv – kortet ritas av `GlobalPageLoader`.
 */
export function PageLoadingMarker({ label }: { label?: string }) {
  usePageLoading(true, label);
  return null;
}
