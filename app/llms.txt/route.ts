import { getSiteContext } from "@/lib/seo";
import { getAllPosts } from "@/lib/blog";
import { PRICING } from "@/lib/platform-content";
import { LANDING_PAGES } from "@/lib/landing-pages";

export const dynamic = "force-dynamic";

/**
 * /llms.txt — a plain-text summary of LunchPad for AI assistants and
 * answer engines (llmstxt.org format). Apex marketing site only.
 */
export async function GET() {
  const site = await getSiteContext();
  if (site.kind !== "platform") {
    return new Response("Not found", { status: 404 });
  }

  const o = site.origin;
  const plans = PRICING.map(
    (p) => `- ${p.name}: $${p.price}/month. ${p.desc} ${p.feats.join("; ")}.`,
  ).join("\n");
  const posts = getAllPosts()
    .map((p) => `- [${p.title}](${o}/blog/${p.slug}): ${p.description}`)
    .join("\n");

  const body = `# LunchPad

> LunchPad is lunch ordering software for restaurants, caterers and food-service operators who run school and office lunch programs. Operators publish a menu, set ordering cutoffs per delivery date, take card payments on the operator's own Stripe account, and get kitchen sheets and printed labels. Built by a restaurant owner who runs a school hot lunch program.

Who it is for: restaurants and caterers serving private and charter schools, PTA/PTO hot lunch programs, daycares and preschools, summer camps, offices and corporate catering.

Key features:
- Menu builder with photos, prices, add-ons and removals
- Ordering cutoffs per delivery date, with automated emails
- Stripe payments to the operator's connected account
- Multi-location support from one dashboard
- Live order dashboard, kitchen-sheet export and refunds
- Automatic kitchen label printing
- Promo codes and multi-day (weekly) checkout
- Branded ordering site per operator, plus an iOS app for parents

## Pricing

Flat monthly plans with a 14-day free trial. LunchPad takes no per-order fee; payments are made on the operator's own Stripe account and Stripe deducts its standard processing fee:
${plans}

## Links

- [Home](${o}/)
- [Start a free trial](${o}/signup)
${LANDING_PAGES.map((lp) => `- [${lp.h1}](${o}${lp.path})`).join("\n")}
- [Contact](${o}/contact)
- [Blog](${o}/blog)

## Guides

${posts}
`;

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
