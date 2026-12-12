"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import type { ChanceSource } from "@/lib/chance";
import { refreshQueueDates } from "@/lib/queue-refresh-actions";
import { ChanceBar, ChanceChip, QueueStamp } from "@/components/chance-meter";

/**
 * Chansen på annonsens sida, med kötider som hämtas om direkt från förmedlingen
 * när sidan öppnas. I listan kan de vara några timmar gamla (hämtningstiden står
 * bredvid); här ska de vara så färska som det går.
 *
 * Sidan ritas först med det vi har – utan att vänta på förmedlingen – och byter
 * till de färska värdena när de kommer. Är de vi har för gamla för att visas alls
 * (se QUEUE_DATES_FRESH_MS) visas den historiska bedömningen under tiden, aldrig
 * en inaktuell "ingen före dig".
 */
export function LiveChance({
  listingId,
  listing,
  userRegisteredAt,
  userYears,
  refresh,
  applicants,
}: {
  listingId: string;
  /** Kötiderna som de står i databasen, redan rensade från för gamla på servern. */
  listing: ChanceSource;
  userRegisteredAt: Date | null;
  userYears: number | null;
  /** Avgjort på servern: är kötiderna äldre än tio minuter och värda att hämta om? */
  refresh: boolean;
  /** "N sökande just nu", om förmedlingen anger det. */
  applicants?: string | null;
}) {
  const t = useTranslations("chance");
  const [current, setCurrent] = useState<ChanceSource>(listing);
  const [loading, setLoading] = useState(refresh);

  useEffect(() => {
    if (!refresh) return;
    let cancelled = false;
    refreshQueueDates(listingId)
      .then((res) => {
        if (cancelled || !res) return;
        setCurrent((cur) => ({ ...cur, queueDates: res.queueDates.map((d) => new Date(d)), queueDatesAt: res.queueDatesAt }));
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [listingId, refresh]);

  return (
    <>
      <ChanceBar userRegisteredAt={userRegisteredAt} userYears={userYears} listing={current} />
      <div className={`space-y-1 p-4 transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading || undefined}>
        <ChanceChip userRegisteredAt={userRegisteredAt} userYears={userYears} listing={current} />
        {applicants && <p className="text-xs text-muted">{applicants}</p>}
        {loading ? (
          <p className="inline-flex items-center gap-1.5 text-[11px] text-muted">
            <RefreshCw className="size-3 animate-spin motion-reduce:animate-none" /> {t("refreshing")}
          </p>
        ) : (
          <QueueStamp listing={current} />
        )}
      </div>
    </>
  );
}
