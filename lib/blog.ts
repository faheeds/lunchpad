import { startSchoolLunchProgram } from "@/content/blog/start-a-school-lunch-program-as-a-restaurant";

/**
 * A LunchPad blog post (apex marketing site only).
 *
 * To publish a new post: add a file under content/blog/ that default-exports
 * a BlogPost, then add it to POSTS below. `body` is Markdown limited to what
 * lib/markdown.ts renders (## / ### headings, paragraphs, lists, quotes,
 * bold, italic, links). Avoid backticks inside the template string.
 */
export type BlogPost = {
  slug: string;
  /** H1 and page heading. */
  title: string;
  /** <title> tag; keep under 60 characters. Falls back to `title`. */
  seoTitle?: string;
  /** Meta description; keep under 155 characters. */
  description: string;
  /** The search phrase this post targets (for editors, not rendered). */
  targetKeyword: string;
  /** ISO dates, YYYY-MM-DD. */
  publishedAt: string;
  updatedAt?: string;
  author: string;
  body: string;
  /** Rendered as an FAQ section and as FAQPage structured data. */
  faq?: { q: string; a: string }[];
};

const POSTS: BlogPost[] = [startSchoolLunchProgram];

export function getAllPosts(): BlogPost[] {
  return [...POSTS].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

export function getPost(slug: string): BlogPost | undefined {
  return POSTS.find((p) => p.slug === slug);
}

export function formatPostDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}
