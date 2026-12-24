"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { Building2, ChevronRight, DoorOpen, Layers, Sparkles } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMediaQuery } from "@/lib/use-media-query";
import { useAnimateEntrance } from "@/lib/use-entrance";
import type { Listing } from "@/generated/prisma/client";
import { formatDate, formatNumber, formatVaning, formatYta, isRecent } from "@/lib/format";
import { ChanceBar, ChanceChip, QueueStamp } from "@/components/chance-meter";
import { ListingImages } from "@/components/listing-images";
import { FavoriteButton } from "@/components/favorite-button";
import { useHoveredListing } from "@/components/hovered-listing";
import type { Locale } from "@/i18n/config";
import { marketInfo, marketOf } from "@/lib/markets";
import type { CardLayout } from "@/lib/card-layout";
import { listingPath } from "@/lib/listing-page";

type ListingLike = Omit<Listing, "annonseradFran" | "annonseradTill" | "firstSeenAt" | "lastSeenAt"> & {
  annonseradFran: Date | string | null;
  annonseradTill: Date | string | null;
  firstSeenAt: Date | string;
};

export function ListingCard({
  listing: l,
  index = 0,
  userRegisteredAt = null,
  userYears = null,
  showChance = true,
  canFavorite = false,
  layout = "comfortable",
  identicalCount = 1,
  onOpen,
}: {
  listing: ListingLike;
  index?: number;
  /** Användarens ködatum i annonsens kö; behövs för att jämföra mot de sökande. */
  userRegisteredAt?: Date | null;
  /** Kötiden i år, uträknad på servern så att hydreringen stämmer. */
  userYears?: number | null;
  showChance?: boolean;
  /** Får användaren favoritmarkera? Falskt för utloggade och konton utan Pro. */
  canFavorite?: boolean;
  /** Hur kortet radas upp; `list` lägger bilden vid sidan av texten. */
  layout?: CardLayout;
  /** Hur många likadana lägenheter kortet står för (se `groupIdentical`). */
  identicalCount?: number;
  /** Anropas precis innan annonsens sida öppnas, så att listan kan spara var man stod. */
  onOpen?: () => void;
}) {
  const t = useTranslations("listings");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const market = marketOf(l.market);
  const info = marketInfo(market);
  // Momentum-plattformen (Syd, Uppsala) lämnar inte ut våningsplan, men anger
  // antal sökande. Där tar sökandena våningens plats bland nyckeltalen.
  //
  // Mätaren kräver ett kötidsunderlag: kvartiler (Stockholm) eller områdessnitt
  // (Väst). Syd och Uppsala har bara antal sökande, HomeQ har ingenting alls –
  // där visas ingen mätare i stället för en tom.
  const showsChance = info.chance === "quartiles" || info.chance === "average";
  const { setHovered, armedId, setArmedId } = useHoveredListing();
  // Pekskärm utan hover: första trycket visar huset på kartan, andra öppnar annonsen.
  // iOS simulerar mouseenter vid tryck, så på sådana enheter ignoreras hover-händelserna helt.
  const noHover = useMediaQuery("(hover: none)");
  const armed = armedId === l.id;
  const isNew = isRecent(l.firstSeenAt);
  const tagKeys = [
    l.nyproduktion && { key: "nyproduktion", cls: "border-warn-line bg-warn-soft text-warn" },
    l.ungdom && { key: "ungdom", cls: "" },
    l.student && { key: "student", cls: "" },
    l.senior && { key: "senior", cls: "" },
    l.korttid && { key: "korttid", cls: "" },
    l.bostadssnabben && info.quickLetTagKey && { key: info.quickLetTagKey, cls: "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-300" },
    l.balkong && { key: "balkong", cls: "" },
    l.hiss && { key: "hiss", cls: "" },
  ].filter(Boolean) as { key: string; cls: string }[];

  const images = l.images ?? [];
  const isList = layout === "list";
  // Kort som servern ritat syns direkt; bara nya kort – en ny sida, en ny
  // sortering – tonas in. Se useAnimateEntrance.
  const animateEntrance = useAnimateEntrance();

  return (
    <motion.div
      initial={animateEntrance ? { opacity: 0, y: 10 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: Math.min(index, 12) * 0.03, ease: [0.22, 1, 0.36, 1] }}
      whileHover={{ y: -2 }}
      // Hovern ligger på hela kortet, inte bara länken, så att bildspelet också
      // markerar huset på kartan.
      onMouseEnter={noHover ? undefined : () => setHovered(l.id)}
      onMouseLeave={noHover ? undefined : () => setHovered(null)}
      className={`card group relative flex overflow-hidden transition hover:shadow-lift ${
        isList ? "flex-row items-stretch" : "flex-col"
      } ${armed ? "ring-2 ring-blue-500/60" : ""}`}
    >
      {/* Bildspel och hjärta ligger utanför länken: en knapp får inte ligga i en <a>. */}
      <div className={isList ? "w-32 shrink-0 sm:w-72" : ""}>
        <ListingImages images={images} alt={`${l.gatuadress}, ${l.stadsdel}`} fill={isList} />
      </div>
      {canFavorite && (
        <div className="absolute right-2 top-2 z-10">
          <FavoriteButton listingId={l.id} />
        </div>
      )}

    {/* Kortet leder till annonsens sida hos oss, inte direkt till förmedlingen –
        därifrån går en knapp vidare. Bilden ligger utanför länken, så ett tryck på
        den förstorar bilden i stället för att öppna sidan. */}
    <Link
      href={listingPath(l.id)}
      // Ingen förhämtning: varje kort som syns hade annars gett ett eget anrop till
      // servern (60 kort = 60 anrop), och det äter av Vercels kvot för CPU-tid.
      prefetch={false}
      // Trycket som bara markerar huset på kartan navigerar inte, och ska då inte
      // tända laddningshuset (som annars lyssnar på alla interna länkklick).
      data-no-page-loader={noHover && !armed ? "" : undefined}
      onFocus={noHover ? undefined : () => setHovered(l.id)}
      onBlur={noHover ? undefined : () => setHovered(null)}
      onClick={(e) => {
        if (!noHover) {
          // Ny flik (cmd/ctrl/skift): listan står kvar här, inget att spara.
          if (!(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) onOpen?.();
          return;
        }
        // Första trycket på det här kortet: markera på kartan i stället för att öppna
        if (!armed) {
          e.preventDefault();
          setHovered(l.id);
          setArmedId(l.id);
          return;
        }
        // Andra trycket: öppna annonsen och nollställ
        setArmedId(null);
        onOpen?.();
      }}
      aria-describedby={armed ? `tap-${l.id}` : undefined}
      className={`flex flex-1 flex-col gap-2.5 ${layout === "compact" ? "p-3" : "p-4"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {isNew && (
              <span className="chip border-accent-line bg-accent-soft text-accent">
                <Sparkles className="size-3" /> {t("card.new")}
              </span>
            )}
            <span className="text-xs font-medium text-muted">
              {l.stadsdel} · {l.kommun}
            </span>
          </div>
          <h3 className="mt-0.5 truncate text-base font-semibold tracking-tight text-ink group-hover:text-accent">{l.gatuadress}</h3>
        </div>
        {/* I listläge ligger hjärtat i kortets övre högra hörn, där pilen annars sitter. */}
        {!(isList && canFavorite) && (
          <ChevronRight className="size-5 shrink-0 text-faint transition group-hover:text-accent" />
        )}
      </div>

      {/* Fjärde nyckeltalet är våning där källan lämnar ut den, annars antal
          sökande. HomeQ har varken det ena eller det andra, och då blir det tre. */}
      <dl className={`grid gap-1.5 text-sm ${info.hasFloor || info.chance !== "none" ? "grid-cols-4" : "grid-cols-3"}`}>
        <Stat label={t("card.rooms")} value={l.antalRum == null ? "–" : formatNumber(l.antalRum, locale)} />
        <Stat label={t("card.area")} value={formatYta(l.yta)} />
        <Stat label={t("card.rentKr")} value={l.hyra == null ? "–" : formatNumber(l.hyra, locale)} />
        {info.hasFloor ? (
          <Stat label={t("card.floor")} value={formatVaning(l.vaning, locale).replace(/^\D+\s/, "")} />
        ) : info.chance !== "none" ? (
          <Stat label={t("card.applicantsShort")} value={l.sokande == null ? "–" : formatNumber(l.sokande, locale)} />
        ) : null}
      </dl>

      {(tagKeys.length > 0 || identicalCount > 1) && (
        <div className="flex flex-wrap gap-1.5">
          {/* Förmedlingen har lagt ut flera identiska objekt. Utan märkningen såg de
              ut som dubbletter; nu står de som ett kort som säger hur många det är. */}
          {identicalCount > 1 && (
            <span className="chip border-accent-line bg-accent-soft text-accent" title={t("card.identicalHint")}>
              <Layers className="size-3" /> {t("card.identical", { count: identicalCount })}
            </span>
          )}
          {tagKeys.map((tag) => (
            <span key={tag.key} className={`chip ${tag.cls}`}>
              {t(`tags.${tag.key}`)}
            </span>
          ))}
        </div>
      )}

      {/* Stapeln går kant i kant: den negativa marginalen tar ut kortets padding. */}
      {showsChance && showChance && (
        <div className={`mt-auto ${layout === "compact" ? "-mx-3" : "-mx-4"}`}>
          <ChanceBar userRegisteredAt={userRegisteredAt} userYears={userYears} listing={l} />
        </div>
      )}
      <div className={`space-y-2 border-t border-line pt-3 ${showsChance && showChance ? "" : "mt-auto"}`}>
        {showsChance &&
          (showChance ? (
            <>
              <ChanceChip userRegisteredAt={userRegisteredAt} userYears={userYears} listing={l} />
              {l.sokande != null && <p className="text-[11px] text-muted">{t("card.applicants", { count: l.sokande })}</p>}
              <QueueStamp listing={l} />
            </>
          ) : (
            <p className="text-xs text-muted">
              <span className="font-medium text-accent">{tc("login")}</span> {t("card.loginForChance")}
              {l.kotidQ1 != null && l.kotidQ3 != null && t("card.similarRequired", { q1: l.kotidQ1, q3: l.kotidQ3 })}
            </p>
          ))}
        {armed && (
          <p id={`tap-${l.id}`} className="rounded-lg bg-blue-50 dark:bg-blue-950 px-2 py-1 text-center text-[11px] font-medium text-blue-700 dark:text-blue-300 sm:hidden">
            {t("card.tapAgain")}
          </p>
        )}
        <div className="flex items-center justify-between gap-2 text-xs text-muted">
          {/* HomeQ:s annonser ligger uppe tills de är uthyrda och har ingen sista
              dag. Raden utelämnas hellre än att visa "Sista dag –". */}
          {info.hasDeadline ? (
            <span className="inline-flex items-center gap-1">
              <DoorOpen className="size-3.5" /> {t("card.lastDay", { date: formatDate(l.annonseradTill, locale) })}
            </span>
          ) : (
            <span />
          )}
          <span className="inline-flex items-center gap-1">
            <Building2 className="size-3.5" /> {l.koNamn ?? l.hyresvard ?? info.name}
          </span>
        </div>
      </div>
    </Link>
    </motion.div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-canvas px-2 py-1.5">
      <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="whitespace-nowrap text-[13px] font-semibold text-ink">{value}</dd>
    </div>
  );
}
