import Link from "next/link";
import { SiteHeaderServer } from "@/components/site-header-server";
import { SiteFooter } from "@/components/site-footer";
import { PRICING } from "@/lib/platform-content";
import type { LandingPageContent } from "@/lib/landing-pages";

/** Server component for a keyword landing page on the apex marketing site. */
export function SeoLandingPage({ page, origin }: { page: LandingPageContent; origin: string }) {
  const url = `${origin}${page.path}`;
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: page.seoTitle,
      description: page.description,
      url,
      dateModified: page.updatedAt,
      about: { "@type": "SoftwareApplication", name: "LunchPad", url: origin },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: page.faq.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
  ];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <SiteHeaderServer />
      <main className="app-content" id="main-content">
        {/* Hero */}
        <section className="bg-editorial-paper px-6 py-14 sm:px-8 sm:py-20">
          <div className="mx-auto max-w-3xl">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-editorial-clay mb-4">
              {page.eyebrow}
            </p>
            <h1 className="font-editorial text-4xl sm:text-5xl font-bold leading-tight text-editorial-ink mb-6">
              {page.h1}
            </h1>
            <p className="text-lg leading-relaxed text-editorial-ink-soft mb-8">{page.lede}</p>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/signup"
                className="inline-block rounded-full bg-editorial-green px-6 py-3 font-semibold text-white hover:bg-editorial-green-deep transition-colors"
              >
                Start free for 14 days
              </Link>
              <Link
                href="/contact"
                className="inline-block rounded-full border border-editorial-line bg-white px-6 py-3 font-semibold text-editorial-ink hover:border-editorial-green transition-colors"
              >
                Talk to us
              </Link>
            </div>
          </div>
        </section>

        {/* Sections */}
        {page.sections.map((section, i) => (
          <section
            key={section.heading}
            className={`${i % 2 === 0 ? "bg-white" : "bg-editorial-paper"} px-6 py-12 sm:px-8 sm:py-16`}
          >
            <div className="mx-auto max-w-5xl">
              <h2 className="font-editorial text-3xl font-bold text-editorial-ink mb-4 max-w-3xl">
                {section.heading}
              </h2>
              {section.intro && (
                <p className="text-editorial-ink-soft leading-relaxed max-w-3xl mb-6">{section.intro}</p>
              )}
              {section.points && (
                <div
                  className={`grid gap-5 sm:grid-cols-2 mt-6 ${
                    section.points.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3"
                  }`}
                >
                  {section.points.map((pt) => (
                    <div
                      key={pt.title}
                      className="rounded-2xl border border-editorial-line bg-editorial-card p-5"
                    >
                      <h3 className="font-editorial text-lg font-semibold text-editorial-ink mb-2">
                        {pt.title}
                      </h3>
                      <p className="text-sm leading-relaxed text-editorial-ink-soft">{pt.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        ))}

        {/* Comparison */}
        <section className="bg-white px-6 py-12 sm:px-8 sm:py-16">
          <div className="mx-auto max-w-4xl">
            <h2 className="font-editorial text-3xl font-bold text-editorial-ink mb-6">
              {page.comparison.heading}
            </h2>
            <div className="overflow-x-auto rounded-2xl border border-editorial-line">
              <table className="w-full text-left text-sm">
                <thead className="bg-editorial-paper text-editorial-ink">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Task</th>
                    <th className="px-4 py-3 font-semibold">The manual way</th>
                    <th className="px-4 py-3 font-semibold">With LunchPad</th>
                  </tr>
                </thead>
                <tbody>
                  {page.comparison.rows.map((r) => (
                    <tr key={r.task} className="border-t border-editorial-line align-top">
                      <td className="px-4 py-3 font-medium text-editorial-ink">{r.task}</td>
                      <td className="px-4 py-3 text-editorial-ink-soft">{r.manual}</td>
                      <td className="px-4 py-3 text-editorial-ink">{r.lunchpad}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Pricing summary (from the same source as the homepage) */}
        <section className="bg-editorial-paper px-6 py-12 sm:px-8 sm:py-16">
          <div className="mx-auto max-w-5xl">
            <h2 className="font-editorial text-3xl font-bold text-editorial-ink mb-2">Pricing</h2>
            <p className="text-editorial-ink-soft mb-6">
              Flat monthly plans, each with a 14-day free trial. No per-order fees from LunchPad.
            </p>
            <div className="grid gap-5 sm:grid-cols-3">
              {PRICING.map((plan) => (
                <div key={plan.name} className="rounded-2xl border border-editorial-line bg-white p-5">
                  <p className="font-editorial text-xl font-semibold text-editorial-ink">{plan.name}</p>
                  <p className="text-3xl font-bold text-editorial-ink my-2">
                    ${plan.price}
                    <span className="text-base font-normal text-editorial-ink-soft">/month</span>
                  </p>
                  <p className="text-sm text-editorial-ink-soft mb-3">{plan.desc}</p>
                  <ul className="space-y-1 text-sm text-editorial-ink-soft list-disc ml-5">
                    {plan.feats.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="bg-white px-6 py-12 sm:px-8 sm:py-16">
          <div className="mx-auto max-w-3xl">
            <h2 className="font-editorial text-3xl font-bold text-editorial-ink mb-6">
              Frequently asked questions
            </h2>
            <div className="space-y-6">
              {page.faq.map((f) => (
                <div key={f.q}>
                  <h3 className="font-editorial text-lg font-semibold text-editorial-ink mb-1">{f.q}</h3>
                  <p className="text-editorial-ink-soft leading-relaxed">{f.a}</p>
                </div>
              ))}
            </div>
            <p className="mt-10 text-editorial-ink-soft">
              New to running a lunch program? Read{" "}
              <Link
                href="/blog/start-a-school-lunch-program-as-a-restaurant"
                className="text-editorial-green underline underline-offset-2"
              >
                how to start a school lunch program as a restaurant
              </Link>
              .
            </p>
          </div>
        </section>

        <SiteFooter />
      </main>
    </>
  );
}
