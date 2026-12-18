import type { Metadata, Viewport } from "next";
import { Oswald, Inter } from "next/font/google";
import { headers } from "next/headers";
import { getCurrentRestaurant } from "@/lib/restaurant";
import { themeCssBlock } from "@/lib/color";
import { getDisplayFont, getBodyFont } from "@/lib/fonts";
import { CookieNotice } from "@/components/cookie-notice";
import { TenantFeaturesProvider } from "@/components/tenant-features";
import { SiteHeaderServer } from "@/components/site-header-server";
import {
  getSiteContext,
  PLATFORM_TITLE,
  PLATFORM_OG_TITLE,
  PLATFORM_DESCRIPTION,
  platformVerification,
} from "@/lib/seo";
import "./globals.css";

const oswald = Oswald({
  subsets: ["latin"],
  variable: "--font-oswald",
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  const restaurant = await getCurrentRestaurant();
  const site = await getSiteContext();
  const title = restaurant ? restaurant.name : PLATFORM_OG_TITLE;
  const description = restaurant
    ? `Order lunch from ${restaurant.name} — powered by LunchPad.`
    : PLATFORM_DESCRIPTION;

  return {
    metadataBase: new URL(site.origin),
    alternates: { canonical: "./" },
    robots: site.kind === "preview" ? { index: false, follow: false } : undefined,
    // Search Console / Bing Webmaster ownership tags — apex marketing site only,
    // never on tenant subdomains or previews.
    verification: !restaurant && site.kind === "platform" ? platformVerification() : undefined,
    title: restaurant
      ? { default: restaurant.name, template: `%s | ${restaurant.name}` }
      : { default: PLATFORM_TITLE, template: "%s | LunchPad" },
    description,
    icons: { icon: [{ url: "/favicon.svg", type: "image/svg+xml" }] },
    // Open Graph (link previews in iMessage, WhatsApp, Slack, etc.)
    // For the platform landing (no restaurant), force LunchPad branding so the
    // share preview is never the most-recently-loaded restaurant's logo.
    openGraph: {
      title,
      description,
      type: "website",
      siteName: "LunchPad",
      // Next.js auto-resolves /opengraph-image.png from app/ — explicit URL avoids
      // any ambiguity about which image to use for restaurant vs platform context.
      images: restaurant
        ? undefined  // each restaurant page can opt into its own og:image later
        : [{ url: "/opengraph-image.png?v=2", width: 1200, height: 630, alt: "LunchPad — Lunch, finally handled." }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: restaurant ? undefined : ["/twitter-image.png?v=2"],
    },
  };
}

export async function generateViewport(): Promise<Viewport> {
  const restaurant = await getCurrentRestaurant();
  const pathname = (await headers()).get("x-pathname") ?? "";
  // Apex marketing pages may be zoomable. Ordering/admin forms stay locked
  // (maximumScale=1) because iOS zooms on input focus otherwise.
  const zoomable = !restaurant && ["/", "/contact", "/privacy", "/terms"].includes(pathname);
  return {
    width: "device-width",
    initialScale: 1,
    ...(zoomable ? {} : { maximumScale: 1 }),
    themeColor: "#2C4031",
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const restaurant = await getCurrentRestaurant();

  // Treat legacy default colors as "not customized" — fall through to editorial defaults
  const isColorCustomized = (color: string | null | undefined, legacyDefault: string): boolean =>
    Boolean(color && color !== legacyDefault);

  const primaryColor = isColorCustomized(restaurant?.primaryColor, "#c41230") ? restaurant?.primaryColor : undefined;
  const accentColor = isColorCustomized(restaurant?.accentColor, "#f59e0b") ? restaurant?.accentColor : undefined;
  const darkColor = isColorCustomized(restaurant?.darkColor, "#1c0505") ? restaurant?.darkColor : undefined;
  const displayFont = isColorCustomized(restaurant?.displayFont, "Oswald") ? restaurant?.displayFont : undefined;

  const displayFontObj = displayFont ? getDisplayFont(displayFont) : getDisplayFont("Fraunces");
  const bodyFont    = getBodyFont(restaurant?.bodyFont);
  const cssBlock = themeCssBlock({
    primaryColor,
    accentColor,
    darkColor,
    heroTitleColor:  restaurant?.heroTitleColor,
    heroAccentColor: restaurant?.heroAccentColor,
    bodyTextColor:   restaurant?.bodyTextColor,
    displayFont,
    bodyFont:        restaurant?.bodyFont,
  });
  // Tag the document so CSS can branch between three layouts on desktop:
  //   is-platform — apex marketing pages (full width)
  //   is-admin    — /admin/* pages on a tenant subdomain (full width)
  //   is-tenant   — customer-facing pages on a tenant subdomain
  //                 (centered phone-card)
  //
  // Middleware sets x-pathname so we can read the current route at the
  // root layout without re-resolving it. Falls back to platform when no
  // restaurant context resolved (apex / unknown host).
  const headerList = await headers();
  const pathname = headerList.get("x-pathname") ?? "";
  const isAdminPath = pathname.startsWith("/admin");
  let shellMode: "is-platform" | "is-tenant" | "is-admin";
  if (isAdminPath) {
    shellMode = "is-admin";
  } else if (!restaurant) {
    shellMode = "is-platform";
  } else {
    shellMode = "is-tenant";
  }

  // Check if tenant is locked (same conditions as admin-side lock)
  let isLockedTenant = false;
  if (shellMode === "is-tenant" && restaurant) {
    const isCancelled = restaurant.subscriptionStatus === "CANCELLED";
    const isExpiredTrial =
      restaurant.subscriptionStatus === "TRIAL" &&
      restaurant.trialEndsAt !== null &&
      new Date() > restaurant.trialEndsAt;
    isLockedTenant = isCancelled || isExpiredTrial;
  }

  return (
    <html lang="en" className={`${oswald.variable} ${inter.variable} ${shellMode}`}>
      <head>
        {shellMode !== "is-admin" && (
          <meta name="apple-itunes-app" content="app-id=6766374605" />
        )}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href={displayFontObj.googleUrl} rel="stylesheet" />
        {bodyFont.id !== displayFontObj.id && (
          <link href={bodyFont.googleUrl} rel="stylesheet" />
        )}
        <style dangerouslySetInnerHTML={{ __html: cssBlock }} />
      </head>
      <body>
        <TenantFeaturesProvider
          weeklyPlanning={restaurant?.weeklyPlanningEnabled ?? true}
          landingV2={restaurant?.landingTemplate === "v2"}
          schoolStyle={!restaurant?.operatorType || restaurant.operatorType === "school"}
        >
        <div className="app-shell">
          {isLockedTenant ? (
            <>
              <SiteHeaderServer />
              <div className="min-h-screen bg-editorial-paper flex items-center justify-center px-4 py-8">
                <div style={{
                  background: "white",
                  borderRadius: 20,
                  padding: "40px 32px",
                  maxWidth: 420,
                  width: "100%",
                  textAlign: "center",
                  border: "1px solid #E3DBC6",
                  boxShadow: "0 18px 44px -22px rgba(33,29,21,0.20)",
                }}>
                  <p style={{ fontSize: 32, marginBottom: 16 }} role="img" aria-label="Locked">🔒</p>
                  <h1 style={{
                    fontFamily: "'Fraunces', Georgia, serif",
                    fontSize: 24,
                    fontWeight: 500,
                    color: "#211D15",
                    marginBottom: 8,
                  }}>
                    Coming soon
                  </h1>
                  <p style={{
                    fontSize: 14,
                    color: "#5B5446",
                    lineHeight: 1.6,
                    marginBottom: restaurant?.contactEmail || restaurant?.contactPhone ? 20 : 0,
                  }}>
                    {restaurant?.name} isn't accepting online orders right now. Please check back soon.
                  </p>
                  {(restaurant?.contactEmail || restaurant?.contactPhone) && (
                    <div style={{ fontSize: 13, color: "#5B5446", lineHeight: 1.6 }}>
                      <p style={{ marginBottom: 8, fontWeight: 500 }}>Questions? Get in touch:</p>
                      {restaurant?.contactEmail && (
                        <p style={{ marginBottom: 4 }}>
                          <a href={`mailto:${restaurant.contactEmail}`} style={{ color: "#2C4031", textDecoration: "none", fontWeight: 500 }}>
                            {restaurant.contactEmail}
                          </a>
                        </p>
                      )}
                      {restaurant?.contactPhone && (
                        <p>
                          <a href={`tel:${restaurant.contactPhone}`} style={{ color: "#2C4031", textDecoration: "none", fontWeight: 500 }}>
                            {restaurant.contactPhone}
                          </a>
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            children
          )}
        </div>
        </TenantFeaturesProvider>
        <CookieNotice />
      </body>
    </html>
  );
}
