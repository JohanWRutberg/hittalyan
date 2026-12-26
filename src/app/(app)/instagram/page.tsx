import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { formatDate, formatKr, formatRum, formatYta } from "@/lib/format";
import { listingPath } from "@/lib/listing-page";
import { placeOf } from "@/lib/instagram/caption";
import { INSTAGRAM_PROFILE_URL } from "@/lib/instagram/profile";
import type { Locale } from "@/i18n/config";
import { publicMetadata } from "@/lib/seo";

/**
 * Sidan som länken i Instagramprofilen (@hittalyan) pekar på. Länkar i
 * inläggstexter går inte att klicka på, så "länk i bio" är vägen från ett inlägg
 * till lägenheten: här ligger de publicerade inläggen, nyast först, och varje
 * lägenhet leder till sin egen annonssida.
 *
 * Inläggen visar bara annonser som är äldre än fördröjningen för utloggade, så
 * annonssidan går att se även utan konto.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return publicMetadata({ title: t("pages.instagram"), description: t("descriptions.instagram"), path: "/instagram" });
}

export default async function InstagramFeedPage() {
  const [t, locale, posts] = await Promise.all([
    getTranslations("instagram"),
    getLocale() as Promise<Locale>,
    prisma.instagramPost.findMany({
      where: { status: "published" },
      orderBy: { publishedAt: "desc" },
      take: 30,
      select: { id: true, listingId: true, images: true, publishedAt: true },
    }),
  ]);
  const listings = await prisma.listing.findMany({ where: { id: { in: posts.map((p) => p.listingId) } } });
  const byId = new Map(listings.map((l) => [l.id, l]));

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="text-muted">{t("intro")}</p>
        <a href={INSTAGRAM_PROFILE_URL} target="_blank" rel="noreferrer" className="text-sm font-semibold text-accent">
          {t("follow")}
        </a>
      </header>

      {posts.length === 0 && <p className="text-muted">{t("empty")}</p>}

      <ul className="space-y-3">
        {posts.map((p) => {
          const l = byId.get(p.listingId);
          if (!l) return null;
          const open = l.active;
          return (
            <li key={p.id}>
              <Link
                href={open ? `${listingPath(l.id)}?utm_source=instagram&utm_medium=social` : "/lagenheter"}
                className="flex items-center gap-4 rounded-xl border border-line bg-surface p-3 transition hover:bg-subtle"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- förmedlingens omslagsbild, se "Bilder" i CLAUDE.md */}
                <img src={p.images[0]} alt="" loading="lazy" className="size-24 shrink-0 rounded-lg bg-subtle object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {formatRum(l.antalRum, locale)} · {placeOf(l)}
                  </p>
                  <p className="text-sm text-muted">
                    {formatYta(l.yta)} · {formatKr(l.hyra, locale)}
                  </p>
                  <p className="text-xs text-faint">
                    {open ? t("published", { date: formatDate(p.publishedAt, locale) }) : t("gone")}
                  </p>
                </div>
                {open && (
                  <span className="hidden items-center gap-1 text-sm font-semibold text-accent sm:inline-flex">
                    {t("seeListing")} <ArrowRight className="size-4" />
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>

      <Link href="/lagenheter" className="btn-primary">
        {t("allListings")}
      </Link>
    </div>
  );
}
