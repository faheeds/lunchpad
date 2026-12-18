import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ host: "" as string | null }));

vi.mock("next/headers", () => ({
  headers: async () => ({ get: (k: string) => (k.toLowerCase() === "host" ? m.host : null) }),
}));
vi.mock("@/lib/db", () => ({ prisma: {} }));

import { GET } from "@/app/llms.txt/route";
import { PRICING } from "@/lib/platform-content";
import { getAllPosts } from "@/lib/blog";

beforeEach(() => {
  m.host = "lunchpad.us";
});

describe("GET /llms.txt", () => {
  it("platform: 200 text/plain with the LunchPad heading and every plan", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/plain/);
    const body = await res.text();
    expect(body.startsWith("# LunchPad\n")).toBe(true);
    for (const p of PRICING) expect(body).toContain(`- ${p.name}: $${p.price}/month.`);
  });

  it("platform: links use the apex origin and list every blog post", async () => {
    const body = await (await GET()).text();
    expect(body).toContain("(https://lunchpad.us/signup)");
    for (const p of getAllPosts()) expect(body).toContain(`(https://lunchpad.us/blog/${p.slug})`);
    expect(body).not.toMatch(/vercel\.app|fss\./);
  });

  it("www host is treated as platform", async () => {
    m.host = "www.lunchpad.us";
    expect((await GET()).status).toBe(200);
  });

  it("tenant host: 404 and no platform content", async () => {
    m.host = "fss.lunchpad.us";
    const res = await GET();
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain("# LunchPad");
  });

  it("preview host (*.vercel.app): 404", async () => {
    m.host = "lunchpad-git-main-x.vercel.app";
    const res = await GET();
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain("Pricing");
  });

  it("lookalike host is not the platform: 404", async () => {
    m.host = "evil-lunchpad.us";
    expect((await GET()).status).toBe(404);
  });
});
