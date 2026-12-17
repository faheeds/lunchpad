import { describe, expect, it } from "vitest";
import { questionKey, summarizeQueries } from "@/lib/assistant/insights";
import type { InsightRow } from "@/lib/assistant/insights";
import { draftsToFaq, faqToDrafts, splitQuestions } from "@/lib/assistant/faq";
import { ASSISTANT_RETENTION_DAYS, retentionCutoff } from "@/lib/assistant/retention";
import { handleClick } from "@/lib/assistant/click";
import { createRateLimiter } from "@/lib/assistant/rate-limit";

const row = (q: string, resultCount: number, extra: Partial<InsightRow> = {}): InsightRow => ({
  q,
  resultCount,
  addedItemId: null,
  source: "TEXT",
  intent: {},
  ...extra,
});

describe("summarizeQueries", () => {
  it("groups questions that differ only by case, spacing and trailing punctuation", () => {
    expect(questionKey("  No   Onions? ")).toBe("no onions");
    const s = summarizeQueries([row("No onions", 3), row("no onions?", 3), row("under $10", 5)], 30);
    expect(s.topQuestions[0]).toEqual({ q: "no onions", count: 2 });
    expect(s.total).toBe(3);
  });

  it("counts zero-result questions as misses but FAQ answers as answered", () => {
    const s = summarizeQueries(
      [
        row("sushi", 0),
        row("Sushi", 0),
        row("do you deliver", 0, { intent: { faq: "delivery" } }),
        row("burger", 4),
      ],
      30,
    );
    expect(s.unansweredCount).toBe(2);
    expect(s.unanswered).toEqual([{ q: "sushi", count: 2 }]);
  });

  it("computes tap-through only over questions that showed results", () => {
    const s = summarizeQueries(
      [row("a", 3, { addedItemId: "x" }), row("b", 3), row("c", 0), row("d", 2, { addedItemId: "y" })],
      30,
    );
    expect(s.clickedCount).toBe(2);
    expect(Math.round((s.clickRate ?? 0) * 100)).toBe(67);
    expect(summarizeQueries([row("c", 0)], 30).clickRate).toBeNull();
  });

  it("counts sources, ignores unknown ones, and handles no rows", () => {
    const s = summarizeQueries([row("a", 1), row("b", 1, { source: "VOICE" }), row("c", 1, { source: "CHIP" }), row("d", 1, { source: "???" })], 7);
    expect(s.bySource).toEqual({ TEXT: 1, VOICE: 1, CHIP: 1 });
    const empty = summarizeQueries([], 30);
    expect(empty.total).toBe(0);
    expect(empty.topQuestions).toEqual([]);
  });

  it("limits the lists to the top 8, most frequent first", () => {
    const rows: InsightRow[] = [];
    for (let i = 0; i < 12; i++) for (let n = 0; n <= i; n++) rows.push(row(`q${i}`, 1));
    const s = summarizeQueries(rows, 30);
    expect(s.topQuestions).toHaveLength(8);
    expect(s.topQuestions[0].q).toBe("q11");
  });
});

describe("FAQ drafts", () => {
  it("round-trips and drops empty entries and duplicate phrasings", () => {
    const faq = draftsToFaq([
      { questions: ["parking", " Parking ", "where do I park", "parking"], answer: " Free lot. " },
      { questions: [""], answer: "orphan" },
      { questions: ["wifi"], answer: "" },
    ]);
    expect(faq).toEqual([{ topic: "parking", patterns: ["parking", "Parking", "where do I park"], answer: "Free lot." }]);
    expect(faqToDrafts(faq)[0].questions).toEqual(["parking", "Parking", "where do I park"]);
  });

  it("splits comma and newline separated questions", () => {
    expect(splitQuestions("parking, where do I park\n lot ,,")).toEqual(["parking", "where do I park", "lot"]);
  });
});

describe("retention", () => {
  it("cuts off at 180 days", () => {
    const now = new Date("2026-12-17T00:00:00Z");
    expect(ASSISTANT_RETENTION_DAYS).toBe(180);
    expect(retentionCutoff(now).toISOString()).toBe("2026-06-20T00:00:00.000Z");
  });
});

describe("handleClick", () => {
  const setup = (changed = true) => {
    const calls: string[][] = [];
    return {
      calls,
      deps: {
        recordClick: async (r: string, q: string, i: string) => {
          calls.push([r, q, i]);
          return changed;
        },
        limiter: createRateLimiter({ limit: 2, windowMs: 60_000 }),
      },
    };
  };

  it("records for the host's tenant, never one named in the body", async () => {
    const { deps, calls } = setup();
    const res = await handleClick({ body: { queryId: "q1", itemId: "i1", restaurantId: "evil" }, ip: "x", restaurant: { id: "A" }, deps });
    expect(res).toEqual({ status: 200, json: { ok: true } });
    expect(calls).toEqual([["A", "q1", "i1"]]);
  });

  it("404s with no tenant or a disabled assistant, and 400s on bad bodies", async () => {
    const { deps } = setup();
    expect((await handleClick({ body: { queryId: "q", itemId: "i" }, ip: "x", restaurant: null, deps })).status).toBe(404);
    expect((await handleClick({ body: { queryId: "q", itemId: "i" }, ip: "x", restaurant: { id: "A", assistantEnabled: false }, deps })).status).toBe(404);
    expect((await handleClick({ body: { queryId: "", itemId: "i" }, ip: "x", restaurant: { id: "A" }, deps })).status).toBe(400);
  });

  it("429s a client that hammers it", async () => {
    const { deps } = setup();
    const hit = () => handleClick({ body: { queryId: "q", itemId: "i" }, ip: "same", restaurant: { id: "A" }, deps });
    expect((await hit()).status).toBe(200);
    expect((await hit()).status).toBe(200);
    expect((await hit()).status).toBe(429);
  });

  it("reports ok:false (not an error) when nothing matched or the write fails", async () => {
    const none = setup(false);
    expect((await handleClick({ body: { queryId: "q", itemId: "i" }, ip: "a", restaurant: { id: "A" }, deps: none.deps })).json).toEqual({ ok: false });
    const boom = {
      recordClick: async () => {
        throw new Error("db");
      },
      limiter: createRateLimiter({ limit: 5, windowMs: 1000 }),
    };
    expect(await handleClick({ body: { queryId: "q", itemId: "i" }, ip: "b", restaurant: { id: "A" }, deps: boom })).toEqual({ status: 200, json: { ok: false } });
  });
});
