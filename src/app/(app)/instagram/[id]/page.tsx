import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { formatKr, formatNumber } from "@/lib/format";
import { listingPath } from "@/lib/listing-page";
import { REGION_NAME, type Region } from "@/lib/instagram/areas";
import { headlineOf } from "@/lib/instagram/caption";
import { AUTO_PUBLISH_HOUR, alternatives, autoPublishesToday, tokenMatches } from "@/lib/instagram/posts";
import { PublishForm, SwapButton } from "@/components/instagram-review";

/**
 * Granskningssidan för dagens Instagraminlägg. Förhandsmailet länkar hit med en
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
  pending: "Väntar på ditt beslut",
  publishing: "Publiceras just nu",
  published: "Publicerat",
  rejected: "Stoppat eller bytt mot ett annat",
  expired: "Gick ut – ett nyare förslag har ersatt det",
  failed: "Publiceringen misslyckades",
};

export default async function InstagramReviewPage({ params, searchParams }: PageProps<"/instagram/[id]">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const token = typeof sp.t === "string" ? sp.t : "";
  const post = await prisma.instagramPost.findUnique({ where: { id } });
  if (!post || !tokenMatches(post, token)) notFound();

  const open = post.status === "pending" || post.status === "failed";
  const listing = await prisma.listing.findUnique({ where: { id: post.listingId } });
  const others = open ? await alternatives(listing) : [];
  const slides = [...post.images.map((_, i) => `/api/instagram/bild/${post.id}/${i}.jpg`), "/instagram/slutbild.jpg"];

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header className="space-y-1">
        <p className="text-sm text-muted">
          Instagram · {REGION_NAME[post.region as Region] ?? post.region} · {STATUS[post.status] ?? post.status}
        </p>
        <h1 className="text-2xl font-bold">{listing ? headlineOf(listing) : post.listingId}</h1>
        {listing && (
          <a href={listingPath(listing.id)} className="text-sm font-semibold text-accent">
            Visa annonsen på hittalyan.se
          </a>
        )}
        {!listing?.active && <p className="text-sm text-warn">Annonsen är inte längre aktiv hos förmedlingen.</p>}
        {autoPublishesToday(post) && (
          <p className="text-sm text-muted">
            Publiceras automatiskt i dag kl. {AUTO_PUBLISH_HOUR}.00 om du inte gör något.
          </p>
        )}
      </header>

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
          <PublishForm id={post.id} token={post.token} caption={post.caption} />
        </section>
      ) : (
        <pre className="whitespace-pre-wrap rounded-xl border border-line bg-subtle p-4 font-sans text-sm">{post.caption}</pre>
      )}

      {others.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold">Eller välj en annan</h2>
          <ul className="space-y-3">
            {others.map(({ listing: l, region }) => (
              <li key={l.id} className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- förmedlingens omslagsbild */}
                <img src={l.images[0]} alt="" loading="lazy" className="size-20 shrink-0 rounded-lg bg-subtle object-cover" />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-semibold">{headlineOf(l)}</p>
                  <p className="text-muted">
                    {REGION_NAME[region]} · {l.yta} m² · {formatKr(l.hyra)}/mån · {formatNumber(l.images.length)} bilder
                    {l.balkong ? " · balkong" : ""}
                    {l.nyproduktion ? " · nyproduktion" : ""}
                  </p>
                  <a href={listingPath(l.id)} target="_blank" rel="noreferrer" className="text-accent">
                    Visa annonsen
                  </a>
                </div>
                <SwapButton id={post.id} token={post.token} listingId={l.id} label="Ta den här" />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
