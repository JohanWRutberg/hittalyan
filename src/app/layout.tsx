import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { cookies } from "next/headers";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Analytics } from "@/components/analytics";
import { CookieConsent } from "@/components/cookie-consent";
import { GlobalPageLoader } from "@/components/global-page-loader";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import { CONSENT_KEY, isConsent } from "@/lib/consent";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return {
    // Gör sidornas kanoniska adresser (se lib/seo.ts) fullständiga.
    metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"),
    title: { default: t("title"), template: t("template") },
    description: t("description"),
    applicationName: "Hitta Lyan",
    appleWebApp: { capable: true, title: "Hitta Lyan", statusBarStyle: "default" },
    icons: { icon: "/icon-192.png", apple: "/apple-icon.png" },
  };
}

export const viewport: Viewport = {
  themeColor: "#157e6c",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [locale, jar] = await Promise.all([getLocale(), cookies()]);
  // Utan mät-id finns inga icke-nödvändiga cookies, och därmed inget att fråga om.
  const gaId = process.env.NEXT_PUBLIC_GA_ID;
  // Svaret i cookierutan, så att rutan inte ritas för den som redan svarat.
  const saved = jar.get(CONSENT_KEY)?.value;
  const consent = isConsent(saved) ? saved : null;
  return (
    <html lang={locale} className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* Sätter ljust eller mörkt läge före första målningen, så sidan aldrig
            blinkar ljus för den som valt mörkt. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        <NextIntlClientProvider>
          {children}
          <CookieConsent enabled={!!gaId} initial={consent} />
          <Analytics gaId={gaId} />
          {/* Laddningshuset vid sidbyten och allt annat som tar tid. Läser
              useSearchParams och behöver därför en egen Suspense-gräns. */}
          <Suspense fallback={null}>
            <GlobalPageLoader />
          </Suspense>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
