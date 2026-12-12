import { getTranslations } from "next-intl/server";
import { Skeleton } from "@/components/skeleton";
import { PageLoadingMarker } from "@/components/global-page-loader";

/**
 * Skelett för en enskild annons. Utan det hade annonslistans skelett (karta,
 * filterrad, kortrutnät) visats, eftersom `lagenheter/loading.tsx` annars gäller
 * även för sidorna under den.
 */
export default async function Loading() {
  const t = await getTranslations("common");
  return (
    <div className="space-y-6" role="status" aria-label={t("loading")}>
      <PageLoadingMarker />
      <Skeleton className="h-5 w-36" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Skeleton className="aspect-[4/3] rounded-2xl" />
        <div className="space-y-5">
          <div className="space-y-2.5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-9 w-72 max-w-full" />
            <Skeleton className="h-4 w-48" />
          </div>
          <div className="grid grid-cols-4 gap-2">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-14 rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-20 rounded-2xl" />
          <Skeleton className="h-11 rounded-xl" />
        </div>
      </div>
    </div>
  );
}
