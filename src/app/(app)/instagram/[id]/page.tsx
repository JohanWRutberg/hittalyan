import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { formatKr } from "@/lib/format";
import { listingPath } from "@/lib/listing-page";
import type { Market } from "@/lib/markets";
import { headlineOf } from "@/lib/instagram/caption";
import { slidePaths, tokenMatches } from "@/lib/instagram/posts";
import { alreadyPublished } from "@/lib/instagram/repeats";
import { MARKET_LABEL, slotWhen } from "@/lib/instagram/schedule";
import { ChooseButton, PublishForm, RerollButton } from "@/components/instagram-review";

/**
 * Granskningssidan för ett Instagraminlägg. Förhandsmailet länkar hit med en
 * hemlig nyckel i adressen, så sidan fungerar utan inloggning – men bara med
 * nyckeln. Den är ett verktyg för ägaren och finns därför bara på svenska, som
 * driftmailen.
 *
 * Publiceringen körs som en server action mot den här sidan och tar 10–30
 * sekunder, därav samma tidsgräns som adminportalen.
 */
export const maxDuration = 60;

export const metadata: Metadata = { title: "Instagram", robots: { index: false, follow: false } };

const STATUS: Record<string, string> = {
  pending: "Väntar på beslut",
  publishing: "Publiceras just nu",
  published: "Publicerat",
  rejected: "Stoppat",
  expired: "Gick ut utan att publiceras",
  failed: "Publiceringen misslyckades",
};

export default async function InstagramReviewPage({ params, searchParams }: PageProps<"/instagram/[id]">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const token = typeof sp.t === "string" ? sp.t : "";
  const post = await prisma.instagramPost.findUnique({ where: { id } });
  if (!post || !tokenMatches(post, token)) notFound();

  const open = post.status === "pending" || post.status === "failed";
  const ids = [...new Set([post.listingId, ...post.options])];
  const rows = await prisma.listing.findMany({ where: { id: { in: ids } } });
  const byId = new Map(rows.map((l) => [l.id, l]));
  const listing = byId.get(post.listingId);
  // Förslagen sparas när de tas fram, men något likadant kan ha lagts ut sedan
  // dess. Därför prövas de igen varje gång sidan öppnas. Den valda står kvar, med
  // en varning, så att det syns vad som hänt.
  const repeats = open ? await alreadyPublished(rows, post.id) : new Set<string>();
  const options = post.options
    .map((oid) => byId.get(oid))
    .filter((l) => l != null)
    .filter((l) => l.id === post.listingId || !repeats.has(l.id));
  const slides = slidePaths(post);
  const label = MARKET_LABEL[post.market as Market] ?? post.market ?? "";
  // En hållen plats (`manual` med `slotAt`) har bara områden som nyligen visats
  // och går inte ut av sig själv.
  const scheduled = post.status === "pending" && post.slotAt != null && !post.manual;
  const autoNote = scheduled
    ? `Publiceras automatiskt ${slotWhen(post.slotAt!)} om du inte gör något.`
    : open && post.manual && post.slotAt
      ? "Publiceras inte av sig själv: alla lägenheter som klarar reglerna ligger i områden som visats de senaste dagarna. Klicka Publicera nu om du vill ha någon av dem ändå – annars hoppas platsen över."
      : open && post.manual
        ? "Framtaget för hand – publiceras bara när du klickar Publicera nu."
        : undefined;

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header className="space-y-1">
        <p className="text-sm text-muted">
          Instagram · {label}
          {post.slotAt ? ` · ${slotWhen(post.slotAt)}` : ""} ·{" "}
          {/* En plats i schemat har redan ett val och går ut av sig själv. */}
          {scheduled ? "Schemalagd" : (STATUS[post.status] ?? post.status)}
        </p>
        <h1 className="text-2xl font-bold">{listing ? headlineOf(listing) : post.listingId}</h1>
        {listing && (
          <a href={listingPath(listing.id)} className="text-sm font-semibold text-accent">
            Visa annonsen på hittalyan.se
          </a>
        )}
        {!listing?.active && <p className="text-sm text-warn">Annonsen är inte längre aktiv hos förmedlingen.</p>}
        {repeats.has(post.listingId) && (
          <p className="text-sm text-warn">
            Samma lägenhet är redan utlagd på Instagram och publiceras inte igen. Välj en annan nedan eller tryck Föreslå nya.
          </p>
        )}
        {autoNote && <p className="text-sm text-muted">{autoNote}</p>}
      </header>

      {open && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="font-semibold">Välj lägenhet</h2>
              <p className="text-sm text-muted">{post.manual ? "Den valda publiceras när du klickar Publicera nu." : "Den valda publiceras. Väljer du ingen blir det alternativ 1."}</p>
            </div>
            <RerollButton id={post.id} token={post.token} />
          </div>
          {sp.slut === "1" && <p className="text-sm text-warn">Det finns inga fler lägenheter att föreslå i den här kön just nu.</p>}
          <ol className="space-y-3">
            {options.map((l, i) => {
              const chosen = l.id === post.listingId;
              return (
                <li
                  key={l.id}
                  className={`flex items-center gap-3 rounded-xl border p-3 ${chosen ? "border-accent-line bg-accent-soft" : "border-line bg-surface"}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- förmedlingens omslagsbild */}
                  <img src={l.images[0]} alt="" loading="lazy" className="size-16 shrink-0 rounded-lg bg-subtle object-cover sm:size-20" />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-semibold">
                      {i + 1}. {headlineOf(l)}
                    </p>
                    <p className="text-muted">
                      {[l.market === "homeq" ? "HomeQ" : null, l.gatuadress, l.yta != null ? `${l.yta} m²` : null, `${formatKr(l.hyra)}/mån`, `${l.images.length} bilder`]
                        .filter(Boolean)
                        .join(" · ")}
                      {l.balkong ? " · balkong" : ""}
                      {l.nyproduktion ? " · nyproduktion" : ""}
                    </p>
                    <a href={listingPath(l.id)} target="_blank" rel="noreferrer" className="text-accent">
                      Visa annonsen
                    </a>
                  </div>
                  {chosen ? (
                    <span className="chip shrink-0 border-accent-line text-accent">Vald</span>
                  ) : l.active ? (
                    <ChooseButton id={post.id} token={post.token} listingId={l.id} />
                  ) : (
                    <span className="chip shrink-0 text-muted">Borttagen</span>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {slides.map((src, i) => (
          // eslint-disable-next-line @next/next/no-img-element -- samma bilder som Instagram hämtar
          <img key={src} src={src} alt={`Bild ${i + 1}`} loading="lazy" className="aspect-square w-full rounded-lg bg-subtle object-cover" />
        ))}
      </section>

      {post.status === "published" && post.permalink && (
        <a href={post.permalink} target="_blank" rel="noreferrer" className="btn-primary">
          Öppna inlägget på Instagram
        </a>
      )}
      {post.status === "failed" && post.error && <p className="text-sm text-danger">{post.error}</p>}

      {open ? (
        <section className="space-y-3">
          <h2 className="font-semibold">Text</h2>
          {/* Byts lägenheten byts texten, och formuläret ska visa den nya. */}
          <PublishForm key={post.listingId} id={post.id} token={post.token} caption={post.caption} />
        </section>
      ) : (
        <pre className="whitespace-pre-wrap rounded-xl border border-line bg-subtle p-4 font-sans text-sm">{post.caption}</pre>
      )}
    </div>
  );
}
