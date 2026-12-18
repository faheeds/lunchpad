import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToString } from "react-dom/server";

const m = vi.hoisted(() => ({
  host: "" as string | null,
  getCurrentRestaurant: vi.fn(),
  NOT_FOUND: new Error("NEXT_NOT_FOUND_SENTINEL"),
}));

vi.mock("next/headers", () => ({
  headers: async () => ({ get: (k: string) => (k.toLowerCase() === "host" ? m.host : null) }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw m.NOT_FOUND;
  },
}));
vi.mock("@/lib/restaurant", () => ({ getCurrentRestaurant: m.getCurrentRestaurant }));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: any) => React.createElement("a", { href, ...rest }, children),
}));
// Header/footer are async / tenant-aware server components; stub them so the
// landing page body can be rendered synchronously with renderToString.
vi.mock("@/components/site-header-server", () => ({
  SiteHeaderServer: () => React.createElement("header", { "data-stub": "header" }),
}));
vi.mock("@/components/site-footer", () => ({
  SiteFooter: () => React.createElement("footer", { "data-stub": "footer" }),
}));

// Components compile with the classic JSX transform under vitest.
(globalThis as any).React = React;

const { LANDING_PAGES, SCHOOL_LUNCH_ORDERING_SOFTWARE, HOT_LUNCH_PROGRAM_SOFTWARE } = await import(
  "@/lib/landing-pages"
);
type LandingPageContent = (typeof LANDING_PAGES)[number];
const { SeoLandingPage } = await import("@/components/seo-landing-page");
const schoolRoute = await import("@/app/(marketing)/school-lunch-ordering-software/page");
const hotRoute = await import("@/app/(marketing)/hot-lunch-program-software/page");
const { default: sitemap } = await import("@/app/sitemap");
const { default: robots } = await import("@/app/robots");
const { GET: llmsGet } = await import("@/app/llms.txt/route");
const { getAllPosts } = await import("@/lib/blog");
const { PRICING } = await import("@/lib/platform-content");
const signupLayout = await import("@/app/signup/layout");

const ROUTES = [
  { page: SCHOOL_LUNCH_ORDERING_SOFTWARE, mod: schoolRoute },
  { page: HOT_LUNCH_PROGRAM_SOFTWARE, mod: hotRoute },
];

/** Every string reachable from a value, recursively. */
function allStrings(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => allStrings(x, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => allStrings(x, out));
  return out;
}

const NO_PER_ORDER_FEE = /no[\s-]+per[\s-]*order[\s-]+fees?/i;
const FREE_OF_PER_ORDER_FEES = /(without|zero|free of|never any)\s+per[\s-]*order\s+fees?/i;
const FABRICATED_PROOF = [/trusted by/i, /\b\d{1,3}(,\d{3})*\+/, /\bthousands of\b/i, /\bhundreds of\b/i, /★/];

// Business decision reversed in #392: LunchPad removed its per-order
// application fee (payments are direct charges on the restaurant's own Stripe
// account), so copy MAY now say LunchPad takes no per-order fee. What it must
// never do is imply payments are free: Stripe's card processing fee still
// applies, and where pricing/fees are described that has to be said.
const PER_ORDER_FEE_CLAIM = new RegExp(`${NO_PER_ORDER_FEE.source}|${FREE_OF_PER_ORDER_FEES.source}|takes? (nothing|no cut) from the order|no cut of the order`, "i");
const STRIPE_FEE_DISCLOSURE = /stripe[^.]*\b(processing|card)[^.]*\bfees?\b|stripe[^.]*\bfees?\b[^.]*\b(processing|card)/i;
// Blanket "free" claims about payments/fees are dishonest regardless of who charges them.
const BLANKET_FREE = [
  /\bno fees\b(?![\s-]*from lunchpad)/i,
  /\bzero fees\b/i,
  /\bfee[\s-]*free\b/i,
  /\bfree (card )?payments?\b/i,
  /\bpayments? (are|is) free\b/i,
  /\bno (card |payment )?processing fees?\b/i,
  /\bno transaction fees?\b/i,
];

/** Strings that claim there are no fees at all (vs. "no per-order fee from LunchPad"). */
function blanketFreeClaims(v: unknown): string[] {
  return allStrings(v).filter((s) => BLANKET_FREE.some((re) => re.test(s)));
}
/**
 * FAQ answers about cost/fees/payment that say LunchPad takes no per-order fee
 * but don't, in the same answer, say Stripe's processing fee still applies.
 */
function undisclosedFaqFeeClaims(faq: { q: string; a: string }[]): string[] {
  return faq
    .filter((f) => PER_ORDER_FEE_CLAIM.test(f.a) && !STRIPE_FEE_DISCLOSURE.test(f.a))
    .map((f) => f.q);
}
/** A whole document (page, llms.txt) that makes the claim must disclose Stripe's fee somewhere. */
function claimWithoutDisclosure(text: string): boolean {
  return PER_ORDER_FEE_CLAIM.test(text) && !STRIPE_FEE_DISCLOSURE.test(text);
}
function offendingSocialProof(v: unknown): string[] {
  return allStrings(v).filter((s) => FABRICATED_PROOF.some((re) => re.test(s)));
}

beforeEach(() => {
  m.host = "lunchpad.us";
  m.getCurrentRestaurant.mockReset();
  m.getCurrentRestaurant.mockResolvedValue(null);
});

describe("lib/landing-pages content", () => {
  it("exports exactly the two landing pages", () => {
    expect(LANDING_PAGES.map((p) => p.path)).toEqual([
      "/school-lunch-ordering-software",
      "/hot-lunch-program-software",
    ]);
  });

  it("seoTitle <= 60 chars, non-empty", () => {
    for (const p of LANDING_PAGES) {
      expect(p.seoTitle.trim().length, p.path).toBeGreaterThan(0);
      expect(p.seoTitle.length, p.path).toBeLessThanOrEqual(60);
    }
  });

  it("description non-empty and <= 170 chars (hard ceiling for every page)", () => {
    for (const p of LANDING_PAGES) {
      expect(p.description.trim().length, p.path).toBeGreaterThan(0);
      expect(p.description.length, p.path).toBeLessThanOrEqual(170);
    }
  });

  it(`${SCHOOL_LUNCH_ORDERING_SOFTWARE.path}: description <= 155 chars`, () => {
    expect(SCHOOL_LUNCH_ORDERING_SOFTWARE.description.length).toBeLessThanOrEqual(155);
  });

  // Was a QA finding on #391 (157 chars); fixed in d151db3.
  it(`${HOT_LUNCH_PROGRAM_SOFTWARE.path}: description <= 155 chars`, () => {
    expect(HOT_LUNCH_PROGRAM_SOFTWARE.description.length).toBeLessThanOrEqual(155);
  });

  it("seoTitle says LunchPad exactly once (it is used as an absolute title, no suffix doubling)", () => {
    for (const p of LANDING_PAGES) expect(p.seoTitle.match(/LunchPad/g)?.length, p.path).toBe(1);
  });

  it("paths are unique, start with '/', single-segment kebab-case and URL-safe", () => {
    const paths = LANDING_PAGES.map((p) => p.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const p of paths) {
      expect(p.startsWith("/")).toBe(true);
      expect(p).toMatch(/^\/[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(encodeURI(p)).toBe(p);
    }
  });

  it("paths never collide with existing apex/tenant/private routes", () => {
    const reserved = ["/", "/signup", "/blog", "/contact", "/privacy", "/terms", "/menu", "/order", "/faq",
      "/admin", "/account", "/api", "/history", "/weekly", "/mobile-login", "/checkout", "/pay"];
    for (const p of LANDING_PAGES) {
      for (const r of reserved) {
        expect(p.path === r || (r !== "/" && p.path.startsWith(`${r}/`)), `${p.path} vs ${r}`).toBe(false);
      }
    }
  });

  it("each page has 3+ FAQ entries and non-empty comparison rows", () => {
    for (const p of LANDING_PAGES) {
      expect(p.faq.length, p.path).toBeGreaterThanOrEqual(3);
      for (const f of p.faq) {
        expect(f.q.trim().length).toBeGreaterThan(0);
        expect(f.a.trim().length).toBeGreaterThan(0);
      }
      expect(p.comparison.heading.trim().length).toBeGreaterThan(0);
      expect(p.comparison.rows.length, p.path).toBeGreaterThan(0);
      for (const r of p.comparison.rows) {
        for (const cell of [r.task, r.manual, r.lunchpad]) expect(cell.trim().length, p.path).toBeGreaterThan(0);
      }
    }
  });

  it("React list keys are unique (section headings, point titles, comparison tasks, FAQ questions)", () => {
    const uniq = (xs: string[], label: string) => expect(new Set(xs).size, label).toBe(xs.length);
    for (const p of LANDING_PAGES) {
      uniq(p.sections.map((s) => s.heading), `${p.path} sections`);
      for (const s of p.sections) if (s.points) uniq(s.points.map((x) => x.title), `${p.path} ${s.heading}`);
      uniq(p.comparison.rows.map((r) => r.task), `${p.path} comparison`);
      uniq(p.faq.map((f) => f.q), `${p.path} faq`);
    }
  });

  it("updatedAt is a valid YYYY-MM-DD date", () => {
    for (const p of LANDING_PAGES) {
      expect(p.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(p.updatedAt))).toBe(false);
    }
  });

  it("no copy claims payments are free or that there are no fees at all", () => {
    expect(blanketFreeClaims(LANDING_PAGES)).toEqual([]);
  });

  it("every FAQ answer that says LunchPad takes no per-order fee also says Stripe's processing fee applies", () => {
    for (const p of LANDING_PAGES) expect(undisclosedFaqFeeClaims(p.faq), p.path).toEqual([]);
  });

  it("the cost FAQ (How much does LunchPad cost?) discloses Stripe's processing fee", () => {
    for (const p of LANDING_PAGES) {
      const costQs = p.faq.filter((f) => /cost|price|pricing|fees?/i.test(f.q));
      expect(costQs.length, p.path).toBeGreaterThan(0);
      for (const f of costQs) expect(f.a, `${p.path}: ${f.q}`).toMatch(STRIPE_FEE_DISCLOSURE);
    }
  });

  it("any page that claims no per-order fee discloses Stripe's processing fee somewhere on the page", () => {
    for (const p of LANDING_PAGES) expect(claimWithoutDisclosure(allStrings(p).join("\n")), p.path).toBe(false);
  });

  it("adversarial: the disclosure check catches an undisclosed claim injected deep in the FAQ", () => {
    for (const bad of [
      "LunchPad takes no per-order fee.",
      "No per-order fees, ever.",
      "Zero per-order fees on every plan.",
      "LunchPad takes nothing from the order.",
    ]) {
      const mutated = structuredClone(LANDING_PAGES);
      mutated[1].faq[2].a = bad;
      expect(undisclosedFaqFeeClaims(mutated[1].faq), bad).toEqual([mutated[1].faq[2].q]);
    }
    // Disclosure in the same answer makes it honest.
    expect(
      undisclosedFaqFeeClaims([{ q: "Fees?", a: "LunchPad takes no per-order fee; Stripe deducts its standard card processing fee." }]),
    ).toEqual([]);
    // A Stripe mention that isn't about its fee does not count as disclosure.
    expect(
      undisclosedFaqFeeClaims([{ q: "Fees?", a: "No per-order fees. Payments go to your Stripe account." }]),
    ).toEqual(["Fees?"]);
  });

  it("adversarial: the blanket-free detector catches injected variants but allows 'no per-order fees from LunchPad'", () => {
    for (const bad of ["No fees!", "Free payments for every school", "Fee-free card payments", "No processing fees", "Payments are free", "No transaction fees"]) {
      const mutated = structuredClone(LANDING_PAGES);
      mutated[0].sections[0].body = bad;
      expect(blanketFreeClaims(mutated), bad).toEqual([bad]);
    }
    expect(blanketFreeClaims(["No per-order fees from LunchPad.", "Every plan has a 14-day free trial.", "Stripe deducts its standard card processing fee."])).toEqual([]);
  });

  it("no fabricated social proof (trusted by, 200+, 10,000+, thousands of, star ratings)", () => {
    expect(offendingSocialProof(LANDING_PAGES)).toEqual([]);
  });

  it("adversarial: social-proof detector catches injected claims but not prices", () => {
    for (const bad of ["Trusted by 200+ schools", "10,000+ meals served", "Loved by thousands of parents", "★★★★★"]) {
      const mutated = structuredClone(LANDING_PAGES);
      mutated[0].faq[0].a = bad;
      expect(offendingSocialProof(mutated), bad).toEqual([bad]);
    }
    expect(offendingSocialProof(["Plans start at $49 a month", "14-day free trial"])).toEqual([]);
  });

  it("prices quoted in landing copy match PRICING", () => {
    const valid = new Set(PRICING.map((p) => p.price));
    for (const s of allStrings(LANDING_PAGES)) {
      for (const [, amount] of s.matchAll(/\$(\d+)/g)) expect(valid.has(amount), s).toBe(true);
    }
  });
});

describe("blog post, signup metadata and llms.txt describe fees honestly", () => {
  it("blog posts (all fields, deep): no blanket 'free/no fees' claim", () => {
    for (const p of getAllPosts()) expect(blanketFreeClaims(p), p.slug).toEqual([]);
  });

  const KNOWN_UNDISCLOSED_POSTS = new Set(["start-a-school-lunch-program-as-a-restaurant"]);

  it("blog posts: any no-per-order-fee claim discloses Stripe's processing fee (except known findings)", () => {
    for (const p of getAllPosts()) {
      if (KNOWN_UNDISCLOSED_POSTS.has(p.slug)) continue;
      expect(claimWithoutDisclosure(allStrings(p).join("\n")), p.slug).toBe(false);
    }
  });

  // QA FINDING (#392): the blog post's pricing paragraph says "a flat monthly fee
  // starting at $49 with no per-order fees from LunchPad" but nowhere says that
  // Stripe's card processing fee still applies (only a generic "payment fees" in
  // an FAQ). Expected: the pricing sentence (or the post) says Stripe deducts its
  // processing fee, as the landing-page FAQs and llms.txt do. Marked it.fails so
  // the suite stays green; it will turn red once the copy is fixed — then drop
  // the slug from KNOWN_UNDISCLOSED_POSTS and delete this test.
  it.fails("FINDING: start-a-school-lunch-program-as-a-restaurant discloses Stripe's fee alongside its no-per-order-fee claim", () => {
    const post = getAllPosts().find((p) => p.slug === "start-a-school-lunch-program-as-a-restaurant")!;
    expect(post).toBeDefined();
    expect(claimWithoutDisclosure(allStrings(post).join("\n"))).toBe(false);
  });

  it("blog post page CTA source makes no blanket free/no-fees claim", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../app/(marketing)/blog/[slug]/page.tsx"), "utf8");
    expect(blanketFreeClaims([src])).toEqual([]);
  });

  it("signup metadata description: <= 155 chars, no blanket free/no-fees claim", () => {
    const d = String(signupLayout.metadata.description ?? "");
    expect(d.length).toBeGreaterThan(0);
    expect(d.length).toBeLessThanOrEqual(155);
    expect(blanketFreeClaims([d])).toEqual([]);
  });

  it("blog post publish date is 2026-12-17", () => {
    expect(getAllPosts().find((p) => p.slug === "start-a-school-lunch-program-as-a-restaurant")?.publishedAt).toBe(
      "2026-12-17",
    );
  });

  it("llms.txt (platform): fee wording is honest and both landing pages are listed on the apex origin", async () => {
    const res = await llmsGet();
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(blanketFreeClaims([body])).toEqual([]);
    expect(claimWithoutDisclosure(body)).toBe(false);
    for (const p of LANDING_PAGES) expect(body).toContain(`[${p.h1}](https://lunchpad.us${p.path})`);
  });

  it("llms.txt still 404s on tenant, custom-domain, lookalike and preview hosts and leaks no landing paths", async () => {
    for (const host of ["fss.lunchpad.us", "lunch.example.com", "evil-lunchpad.us", "lunchpad-git-x.vercel.app"]) {
      m.host = host;
      const res = await llmsGet();
      expect(res.status, host).toBe(404);
      const body = await res.text();
      for (const p of LANDING_PAGES) expect(body).not.toContain(p.path);
    }
  });
});

describe("landing page route modules", () => {
  for (const { page, mod } of ROUTES) {
    describe(page.path, () => {
      it("metadata: absolute title, description, canonical = page.path, OG title = h1", () => {
        const md = mod.metadata as any;
        expect(md.title).toEqual({ absolute: page.seoTitle });
        expect(md.description).toBe(page.description);
        expect(md.alternates.canonical).toBe(page.path);
        expect(md.openGraph).toMatchObject({ title: page.h1, description: page.description, type: "website" });
      });

      it("is force-dynamic (guard runs per request, host-dependent)", () => {
        expect(mod.dynamic).toBe("force-dynamic");
      });

      it("platform host: renders the landing page with apex-origin JSON-LD and h1", async () => {
        const el = await mod.default();
        const html = renderToString(el);
        expect(html).toContain(page.h1.replace(/&/g, "&amp;"));
        expect(html).toContain(`"url":"https://lunchpad.us${page.path}"`);
        expect(html).toContain('"@type":"FAQPage"');
        // Rendered page: no blanket free claims; a no-per-order-fee claim must
        // come with Stripe's processing-fee disclosure on the same page.
        const text = html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'");
        expect(blanketFreeClaims([text])).toEqual([]);
        expect(claimWithoutDisclosure(text)).toBe(false);
        for (const plan of PRICING) expect(html).toContain(plan.name);
      });

      it("www host is the platform too", async () => {
        m.host = "www.lunchpad.us";
        await expect(mod.default()).resolves.toBeTruthy();
      });

      it("tenant subdomain: notFound() and no DB lookup needed", async () => {
        m.host = "fss.lunchpad.us";
        await expect(mod.default()).rejects.toBe(m.NOT_FOUND);
        expect(m.getCurrentRestaurant).not.toHaveBeenCalled();
      });

      it("tenant custom domain and lookalike host: notFound()", async () => {
        for (const host of ["lunch.example.com", "evil-lunchpad.us", "lunchpad.us.evil.com"]) {
          m.host = host;
          await expect(mod.default(), host).rejects.toBe(m.NOT_FOUND);
        }
      });

      it("platform host but a restaurant resolves (e.g. slug header present): notFound()", async () => {
        m.getCurrentRestaurant.mockResolvedValue({ id: "r1", name: "FSS" });
        await expect(mod.default()).rejects.toBe(m.NOT_FOUND);
        expect(m.getCurrentRestaurant).toHaveBeenCalledTimes(1);
      });

      it("platform host when getCurrentRestaurant rejects: error propagates (documents behaviour, not a 404)", async () => {
        m.getCurrentRestaurant.mockRejectedValue(new Error("db down"));
        await expect(mod.default()).rejects.toThrow("db down");
      });
    });
  }
});

describe("SeoLandingPage rendering", () => {
  it("JSON-LD escapes '<' so FAQ text cannot break out of the script tag", () => {
    const evil: LandingPageContent = structuredClone(SCHOOL_LUNCH_ORDERING_SOFTWARE);
    evil.faq[0].a = "</script><script>alert(1)</script>";
    const html = renderToString(React.createElement(SeoLandingPage, { page: evil, origin: "https://lunchpad.us" }));
    const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(ld).not.toBeNull();
    expect(ld![1]).not.toContain("<");
    expect(ld![1]).toContain("\\u003c/script>");
    expect(html).not.toContain("<script>alert(1)</script>");
  });

  it("JSON-LD dateModified equals page.updatedAt and every FAQ is in FAQPage", () => {
    for (const page of LANDING_PAGES) {
      const html = renderToString(React.createElement(SeoLandingPage, { page, origin: "https://lunchpad.us" }));
      const raw = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1];
      const ld = JSON.parse(raw);
      expect(ld[0]).toMatchObject({ "@type": "WebPage", dateModified: page.updatedAt, name: page.seoTitle });
      expect(ld[1]["@type"]).toBe("FAQPage");
      expect(ld[1].mainEntity.map((q: any) => q.name)).toEqual(page.faq.map((f) => f.q));
    }
  });
});

describe("sitemap entries for landing pages", () => {
  it("platform: each landing page has priority 0.9, monthly, lastModified = page.updatedAt", async () => {
    const s = await sitemap();
    for (const p of LANDING_PAGES) {
      const entries = s.filter((e) => e.url === `https://lunchpad.us${p.path}`);
      expect(entries, p.path).toHaveLength(1);
      expect(entries[0]).toEqual({
        url: `https://lunchpad.us${p.path}`,
        lastModified: p.updatedAt,
        changeFrequency: "monthly",
        priority: 0.9,
      });
    }
  });

  it("platform: no duplicate urls; landing pages come right after /signup", async () => {
    const urls = (await sitemap()).map((e) => new URL(e.url).pathname);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls.slice(1, 4)).toEqual(["/signup", ...LANDING_PAGES.map((p) => p.path)]);
  });

  it("tenant sitemap never lists landing pages", async () => {
    m.host = "fss.lunchpad.us";
    m.getCurrentRestaurant.mockResolvedValue({ id: "r1" });
    const urls = (await sitemap()).map((e) => new URL(e.url).pathname);
    expect(urls.length).toBeGreaterThan(0);
    for (const p of LANDING_PAGES) expect(urls).not.toContain(p.path);
  });

  it("preview sitemap stays empty", async () => {
    m.host = "foo.vercel.app";
    expect(await sitemap()).toEqual([]);
  });

  it("platform robots does not disallow the landing pages", async () => {
    const r = await robots();
    const rules = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    const disallow = ([] as string[]).concat(rules.disallow ?? []);
    for (const p of LANDING_PAGES) {
      expect(disallow.some((d) => p.path === d || p.path.startsWith(d.endsWith("/") ? d : `${d}/`))).toBe(false);
    }
  });
});
