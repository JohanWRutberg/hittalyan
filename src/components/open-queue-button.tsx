"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { ArrowRight } from "lucide-react";
import { setMarket } from "@/lib/market-actions";
import { usePageLoading } from "@/lib/page-loading";
import type { Market } from "@/lib/markets";

/**
 * Öppnar listan i en bestämd kö. För utloggade: en vanlig länk till /lagenheter hade
 * visat den kö som cookien råkar säga, alltså Stockholm för den som kom via Google
 * till Göteborgssidan. Inloggade får en vanlig länk, för deras kö står på kontot och
 * ska inte bytas av ett klick på en informationssida.
 */
export function OpenQueueButton({ market, label }: { market: Market; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  usePageLoading(pending);
  return (
    <button
      type="button"
      disabled={pending}
      className="btn-secondary"
      onClick={() =>
        start(async () => {
          await setMarket(market);
          router.push("/lagenheter");
        })
      }
    >
      {label} <ArrowRight className="size-4" />
    </button>
  );
}
