import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteHeaderServer } from "@/components/site-header-server";
import { SiteFooter } from "@/components/site-footer";
import { getCurrentRestaurant } from "@/lib/restaurant";
import { getSiteContext } from "@/lib/seo";
import { getAllPosts, formatPostDate } from "@/lib/blog";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Blog: running a school and office lunch program",
  description:
    "Practical guides for restaurants, caterers and PTA coordinators who run school and office lunch programs: menus, pricing, cutoffs, payments and delivery.",
};

export default async function BlogIndexPage() {
  // The blog belongs to the LunchPad marketing site only — never on a
  // restaurant's ordering subdomain or custom domain.
  const site = await getSiteContext();
  if (site.kind === "tenant" || (await getCurrentRestaurant())) notFound();

  const posts = getAllPosts();

  return (
    <>
      <SiteHeaderServer />
      <main className="app-content" id="main-content">
        <div className="bg-editorial-paper px-6 py-12 sm:px-8 sm:py-16">
          <div className="mx-auto max-w-2xl">
            <h1 className="font-editorial text-4xl font-bold text-editorial-ink mb-4">
              The LunchPad blog
            </h1>
            <p className="text-editorial-ink-soft leading-relaxed">
              Guides for restaurants, caterers and coordinators who run school and office
              lunch programs, from someone who runs one every week.
            </p>
          </div>
        </div>

        <div className="bg-white px-6 py-12 sm:px-8 sm:py-16">
          <ul className="mx-auto max-w-2xl space-y-10">
            {posts.map((post) => (
              <li key={post.slug}>
                <p className="text-sm text-editorial-ink-faint mb-2">
                  <time dateTime={post.publishedAt}>{formatPostDate(post.publishedAt)}</time>
                </p>
                <h2 className="font-editorial text-2xl font-bold text-editorial-ink mb-2">
                  <Link
                    href={`/blog/${post.slug}`}
                    className="hover:text-editorial-green transition-colors"
                  >
                    {post.title}
                  </Link>
                </h2>
                <p className="text-editorial-ink-soft leading-relaxed">{post.description}</p>
              </li>
            ))}
          </ul>
        </div>

        <SiteFooter />
      </main>
    </>
  );
}
