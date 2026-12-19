"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { BellPlus, Check, Crown } from "lucide-react";
import { ModalDialog } from "@/components/modal-dialog";
import { formatDate, formatKr } from "@/lib/format";
import type { CompletedPurchase } from "@/lib/stripe";
import type { Locale } from "@/i18n/config";
import { trackEvent } from "@/lib/analytics";

/**
 * Tacket när användaren kommer tillbaka från Stripes kassa: vad som köptes,
 * vad det kostade och vad som ingår nu. Köpet läses ur Stripe på servern
 * (`completedPurchase()`), så det stämmer även om webhooken inte hunnit fram.
 *
 * När den stängs tas `status` och `session_id` bort ur adressen, så att den
 * inte dyker upp igen vid en omladdning eller när man går tillbaka i historiken.
 */
export function PurchaseDialog({ purchase, sessionId }: { purchase: CompletedPurchase; sessionId: string }) {
  const t = useTranslations("pro");
  const locale = useLocale() as Locale;
  const [open, setOpen] = useState(true);
  const titleId = useId();
  const features = t.raw("features.pro") as string[];

  // Köpet till Google Analytics, en gång per köp och flik: tacket visas igen om
  // sidan laddas om innan rutan stängts. Kassans sessions-id är transaktions-id,
  // så att GA dessutom kan slå ihop dubbletter.
  useEffect(() => {
    const key = `hl_ga_purchase_${sessionId}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      /* blockerad lagring: skicka ändå, GA slår ihop på transaktions-id */
    }
    trackEvent("purchase", {
      transaction_id: sessionId,
      value: purchase.amount,
      currency: "SEK",
      items: [{ item_id: purchase.priceKey, item_name: `Pro ${purchase.priceKey}`, price: purchase.amount, quantity: 1 }],
    });
  }, [sessionId, purchase.amount, purchase.priceKey]);

  const detail = purchase.firstChargeAt
    ? t("welcome.deferred", { date: formatDate(purchase.firstChargeAt, locale) })
    : purchase.renewsAt
      ? t("welcome.renews", { date: formatDate(purchase.renewsAt, locale) })
      : t("welcome.pass", { months: purchase.passMonths ?? 3 });

  function handleClose() {
    setOpen(false);
    clearStatusParam();
  }

  return (
    <ModalDialog open={open} onClose={handleClose} labelledBy={titleId} className="max-w-md overflow-hidden">
      <div className="bg-accent-soft px-6 pb-6 pt-8 text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-brand-600 text-white shadow-lift">
          <Crown className="size-7" />
        </span>
        <h2 id={titleId} className="mt-4 text-xl font-bold tracking-tight">
          {t("welcome.title")}
        </h2>
        <p className="mt-1.5 text-sm text-muted">{t("welcome.lead")}</p>
      </div>

      <div className="space-y-5 p-6">
        <div className="rounded-xl border border-line bg-subtle px-4 py-3">
          <div className="flex items-baseline justify-between gap-3">
            <p className="font-semibold">
              {t("title")} · {t(`prices.${purchase.priceKey}.title`)}
            </p>
            <p className="shrink-0 font-semibold">{formatKr(purchase.amount, locale)}</p>
          </div>
          <p className="mt-0.5 text-sm text-muted">{detail}</p>
        </div>

        <div>
          <h3 className="text-sm font-semibold">{t("welcome.nowIncluded")}</h3>
          <ul className="mt-2 space-y-2 text-sm">
            {features.map((f) => (
              <li key={f} className="flex items-start gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-accent" /> {f}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Stäng står först i DOM:en och får fokus; på mobil visas den sist. */}
      <form method="dialog" className="flex flex-col-reverse gap-2 border-t border-line bg-subtle px-6 py-4 sm:flex-row sm:justify-end">
        <button className="btn-secondary">{t("welcome.close")}</button>
        <Link href="/bevakningar/ny" className="btn-primary">
          <BellPlus className="size-4" /> {t("welcome.cta")}
        </Link>
      </form>
    </ModalDialog>
  );
}

/** Tar bort kassans `status` och `session_id` ur adressen, utan ny hämtning. */
function clearStatusParam() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("status") && !url.searchParams.has("session_id")) return;
  url.searchParams.delete("status");
  url.searchParams.delete("session_id");
  window.history.replaceState(window.history.state, "", url);
}

/**
 * Städar adressen när en statusrad på /pro visats ("Köpet avbröts" och liknande).
 * Raden står kvar tills man lämnar sidan, men kommer inte tillbaka vid en
 * omladdning – förut stod "Köpet avbröts" kvar varje gång.
 */
export function ClearStatusParam() {
  useEffect(clearStatusParam, []);
  return null;
}
