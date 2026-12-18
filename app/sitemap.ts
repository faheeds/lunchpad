import type { MetadataRoute } from "next";
import { getSiteContext } from "@/lib/seo";
import { getCurrentRestaurant } from "@/lib/restaurant";
import { getAllPosts } from "@/lib/blog";
import { LANDING_PAGES } from "@/lib/landing-pages";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = await getSiteContext();
  if (site.kind === "preview") return [];

  if (site.kind === "platform") {
    const posts = getAllPosts();
    const latestPost = posts[0]?.updatedAt ?? posts[0]?.publishedAt;
    return [
      { url: `${site.origin}/`, changeFrequency: "weekly", priority: 1 },
      { url: `${site.origin}/signup`, changeFrequency: "monthly", priority: 0.8 },
      ...LANDING_PAGES.map((lp) => ({
        url: `${site.origin}${lp.path}`,
        lastModified: lp.updatedAt,
        changeFrequency: "monthly" as const,
        priority: 0.9,
      })),
      {
        url: `${site.origin}/blog`,
        changeFrequency: "weekly",
        priority: 0.7,
        ...(latestPost ? { lastModified: latestPost } : {}),
      },
      ...posts.map((p) => ({
        url: `${site.origin}/blog/${p.slug}`,
        lastModified: p.updatedAt ?? p.publishedAt,
        changeFrequency: "monthly" as const,
        priority: 0.6,
      })),
      { url: `${site.origin}/contact`, changeFrequency: "yearly", priority: 0.3 },
      { url: `${site.origin}/privacy`, changeFrequency: "yearly", priority: 0.1 },
      { url: `${site.origin}/terms`, changeFrequency: "yearly", priority: 0.1 },
    ];
  }

  const restaurant = await getCurrentRestaurant().catch(() => null);
  if (!restaurant) return [];
  return ["/", "/menu", "/order", "/faq", "/contact"].map((p) => ({ url: `${site.origin}${p}` }));
}
