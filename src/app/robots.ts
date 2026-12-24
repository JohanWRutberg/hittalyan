import type { MetadataRoute } from "next";

const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

/** Kräver inloggning, så en robot får bara en omdirigering – som ändå kostar CPU-tid. */
const PRIVATE = ["/admin", "/bevakningar", "/konto", "/pro", "/kontakt"];

/**
 * Robotar som samlar in data åt sina egna tjänster och inte skickar några besökare.
 * Varje sida de hämtar ritas på servern och äter av Vercels kvot.
 */
const UNWANTED = ["AhrefsBot", "SemrushBot", "MJ12bot", "DotBot", "Bytespider"];

/**
 * **Spärra aldrig hela `/api/`.** Instagram hämtar inläggens bilder från
 * `/api/instagram/bild/`, och en robot som följer reglerna hade då nekats.
 *
 * Granskningssidorna `/instagram/<id>` står inte heller här: de har `noindex`, och
 * den syns bara för en robot som får öppna sidan.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      // `/login?` är varianterna med `next=`, en per annons. Själva /login är öppen.
      { userAgent: "*", allow: "/", disallow: [...PRIVATE, "/api/auth/", "/api/cron/", "/login?"] },
      { userAgent: UNWANTED, disallow: "/" },
    ],
    sitemap: `${appUrl}/sitemap.xml`,
  };
}
