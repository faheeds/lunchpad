import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteHeaderServer } from "@/components/site-header-server";
import { SiteFooter } from "@/components/site-footer";
import { getCurrentRestaurant } from "@/lib/restaurant";
import { getSiteContext } from "@/lib/seo";
import { getPost, formatPostDate } from "@/lib/blog";
import { renderMarkdown } from "@/lib/markdown";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const post = getPost(slug);
  if (!post) return {};
  return {
    // absolute: the template would append "| LunchPad" past 60 characters
    title: { absolute: post.seoTitle ?? post.title },
    description: post.description,
    alternates: { canonical: `/blog/${post.slug}` },
    openGraph: {
      type: "article",
      title: post.title,
      description: post.description,
      publishedTime: post.publishedAt,
      modifiedTime: post.updatedAt ?? post.publishedAt,
      authors: [post.author],
    },
  };
}

function jsonLd(origin: string, post: NonNullable<ReturnType<typeof getPost>>) {
  const url = `${origin}/blog/${post.slug}`;
  const blocks: Record<string, unknown>[] = [
    {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: post.title,
      description: post.description,
      datePublished: post.publishedAt,
      dateModified: post.updatedAt ?? post.publishedAt,
      author: { "@type": "Person", name: post.author },
      publisher: { "@type": "Organization", name: "LunchPad", url: origin },
      mainEntityOfPage: url,
      url,
    },
  ];
  if (post.faq?.length) {
    blocks.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: post.faq.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    });
  }
  return blocks;
}

export default async function BlogPostPage({ params }: Props) {
  const site = await getSiteContext();
  if (site.kind === "tenant" || (await getCurrentRestaurant())) notFound();

  const { slug } = await params;
  const post = getPost(slug);
  if (!post) notFound();

  const html = renderMarkdown(post.body);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd(site.origin, post)).replace(/</g, "\\u003c"),
        }}
      />
      <SiteHeaderServer />
      <main className="app-content" id="main-content">
        <article>
          <header className="bg-editorial-paper px-6 py-12 sm:px-8 sm:py-16">
            <div className="mx-auto max-w-2xl">
              <p className="text-sm text-editorial-ink-faint mb-3">
                <Link href="/blog" className="hover:text-editorial-green transition-colors">
                  Blog
                </Link>
                {" · "}
                <time dateTime={post.publishedAt}>{formatPostDate(post.publishedAt)}</time>
                {" · "}
                {post.author}
              </p>
              <h1 className="font-editorial text-4xl font-bold text-editorial-ink leading-tight">
                {post.title}
              </h1>
            </div>
          </header>

          <div className="bg-white px-6 py-12 sm:px-8 sm:py-16">
            <div className="mx-auto max-w-2xl">
              {/* Body is our own Markdown, rendered by lib/markdown.ts with all text escaped. */}
              <div className="lp-article" dangerouslySetInnerHTML={{ __html: html }} />

              {post.faq?.length ? (
                <section className="lp-article mt-8">
                  <h2 id="faq">Frequently asked questions</h2>
                  {post.faq.map((f) => (
                    <div key={f.q}>
                      <h3>{f.q}</h3>
                      <p>{f.a}</p>
                    </div>
                  ))}
                </section>
              ) : null}

              <div className="mt-12 rounded-2xl border border-editorial-line bg-editorial-card p-6">
                <p className="font-editorial text-xl font-semibold text-editorial-ink mb-2">
                  Run your lunch program on LunchPad
                </p>
                <p className="text-editorial-ink-soft mb-4">
                  Online menus, ordering cutoffs, card payments and kitchen labels in one place.
                  No per-order fees.
                </p>
                <Link
                  href="/signup"
                  className="inline-block rounded-full bg-editorial-green px-6 py-3 font-semibold text-white hover:bg-editorial-green-deep transition-colors"
                >
                  Start free for 14 days
                </Link>
              </div>
            </div>
          </div>
        </article>

        <SiteFooter />
      </main>
    </>
  );
}
