import { describe, expect, it } from "vitest";
import { formatPostDate, getAllPosts, getPost } from "@/lib/blog";

const posts = getAllPosts();

describe("lib/blog", () => {
  it("has at least one post", () => {
    expect(posts.length).toBeGreaterThan(0);
  });

  it("getAllPosts is sorted newest first", () => {
    for (let i = 1; i < posts.length; i++) {
      expect(posts[i - 1].publishedAt >= posts[i].publishedAt).toBe(true);
    }
  });

  it("getAllPosts returns a copy: mutating it does not affect later calls", () => {
    const a = getAllPosts();
    a.length = 0;
    expect(getAllPosts().length).toBe(posts.length);
  });

  it("every post has seoTitle-or-title <= 60 chars and description <= 155 chars", () => {
    for (const p of posts) {
      expect((p.seoTitle ?? p.title).length, p.slug).toBeLessThanOrEqual(60);
      expect(p.description.length, p.slug).toBeLessThanOrEqual(155);
      expect(p.description.trim().length).toBeGreaterThan(0);
    }
  });

  it("slugs are unique and URL-safe", () => {
    const slugs = posts.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const s of slugs) {
      expect(s).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(encodeURIComponent(s)).toBe(s);
    }
  });

  it("dates are valid YYYY-MM-DD and updatedAt is not before publishedAt", () => {
    for (const p of posts) {
      expect(p.publishedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(p.publishedAt))).toBe(false);
      if (p.updatedAt) expect(p.updatedAt >= p.publishedAt).toBe(true);
    }
  });

  it("getPost returns the post for a known slug", () => {
    for (const p of posts) expect(getPost(p.slug)).toBe(p);
  });

  it("getPost returns undefined for unknown or malformed slugs", () => {
    for (const s of ["does-not-exist", "", "../etc/passwd", posts[0].slug.toUpperCase(), `${posts[0].slug}/`]) {
      expect(getPost(s)).toBeUndefined();
    }
  });

  it("formatPostDate is timezone-stable", () => {
    expect(formatPostDate("2026-01-01")).toBe("January 1, 2026");
  });
});
