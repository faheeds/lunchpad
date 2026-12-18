import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SeoLandingPage } from "@/components/seo-landing-page";
import { getCurrentRestaurant } from "@/lib/restaurant";
import { getSiteContext } from "@/lib/seo";
import { SCHOOL_LUNCH_ORDERING_SOFTWARE as page } from "@/lib/landing-pages";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { absolute: page.seoTitle },
  description: page.description,
  alternates: { canonical: page.path },
  openGraph: { title: page.h1, description: page.description, type: "website" },
};

export default async function Page() {
  // Marketing page for the LunchPad apex site only, never on a tenant's
  // ordering subdomain or custom domain.
  const site = await getSiteContext();
  if (site.kind === "tenant" || (await getCurrentRestaurant())) notFound();
  return <SeoLandingPage page={page} origin={site.origin} />;
}
