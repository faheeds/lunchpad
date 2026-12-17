import { describe, expect, it } from "vitest";
import { handleAssistant } from "@/lib/assistant/handler";
import type { AssistantDeps, AssistantLogRow, AssistantTenant, TenantData } from "@/lib/assistant/handler";
import { buildVocab } from "@/lib/assistant";
import type { AssistantItem } from "@/lib/assistant";
import { createRateLimiter } from "@/lib/assistant/rate-limit";
import { parseFaq, stripCategoryPrefix, toAssistantItem } from "@/lib/assistant/map";
import { BURGER_MENU } from "./fixtures/assistant-menu";

const tenant = (id: string, over: Partial<AssistantTenant> = {}): AssistantTenant => ({
  id,
  name: `Tenant ${id}`,
  contactPhone: "555-0100",
  contactEmail: null,
  deliveryEnabled: false,
  allergenNotice: null,
  ...over,
});

const item = (id: string, name: string, category = "Mains"): AssistantItem => ({ ...BURGER_MENU[0], id, slug: id, name, category, keywords: [], removals: [] });

function setup(limit = 30) {
  const calls: string[] = [];
  const logs: AssistantLogRow[] = [];
  const data: Record<string, AssistantItem[]> = {
    A: [item("a1", "Alpha Burger"), item("a2", "Alpha Fries", "Sides")],
    B: [item("b1", "Bravo Burger")],
  };
  const deps: AssistantDeps = {
    loadData: async (r) => {
      calls.push(r.id);
      const items = data[r.id] ?? [];
      const out: TenantData = { items, vocab: buildVocab(items), faq: [], popularity: {} };
      return out;
    },
    logQuery: async (row) => {
      logs.push(row);
      return `cq_${logs.length}`;
    },
    limiter: createRateLimiter({ limit, windowMs: 60_000 }),
  };
  return { deps, calls, logs };
}

describe("handleAssistant", () => {
  it("never returns another tenant's items, whatever the body says", async () => {
    const { deps, calls } = setup();
    const res = await handleAssistant({
      body: { q: "burger", restaurantId: "B", restaurant: { id: "B" } },
      ip: "1.1.1.1",
      restaurant: tenant("A"),
      deps,
    });
    expect(res.status).toBe(200);
    const json = res.json as { results: { name: string }[] };
    expect(json.results.map((r) => r.name)).toEqual(["Alpha Burger"]);
    expect(calls).toEqual(["A"]);
  });

  it("returns 404 with no tenant or when the assistant is switched off", async () => {
    const { deps, calls } = setup();
    expect((await handleAssistant({ body: { q: "burger" }, ip: "x", restaurant: null, deps })).status).toBe(404);
    const off = await handleAssistant({ body: { q: "burger" }, ip: "x", restaurant: tenant("A", { assistantEnabled: false }), deps });
    expect(off.status).toBe(404);
    expect(calls).toHaveLength(0);
    const unset = await handleAssistant({ body: { q: "burger" }, ip: "x", restaurant: tenant("A", { assistantEnabled: undefined }), deps });
    expect(unset.status).toBe(200);
  });

  it("rejects bad input with 400", async () => {
    const { deps } = setup();
    for (const body of [null, {}, { q: "" }, { q: "   " }, { q: "x".repeat(201) }, { q: 5 }, { q: "ok", source: "FAX" }]) {
      const res = await handleAssistant({ body, ip: "x", restaurant: tenant("A"), deps });
      expect(res.status).toBe(400);
    }
  });

  it("rate-limits per client with a Retry-After header", async () => {
    const { deps } = setup(3);
    const ask = (ip: string) => handleAssistant({ body: { q: "burger" }, ip, restaurant: tenant("A"), deps });
    expect((await ask("1.1.1.1")).status).toBe(200);
    expect((await ask("1.1.1.1")).status).toBe(200);
    expect((await ask("1.1.1.1")).status).toBe(200);
    const blocked = await ask("1.1.1.1");
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers?.["Retry-After"])).toBeGreaterThan(0);
    expect((await ask("2.2.2.2")).status).toBe(200);
  });

  it("logs the question without any client identity and returns the query id", async () => {
    const { deps, logs } = setup();
    const res = await handleAssistant({
      body: { q: "  Burger  ", source: "VOICE" },
      ip: "9.9.9.9",
      restaurant: tenant("A"),
      deps,
    });
    expect((res.json as { queryId: string }).queryId).toBe("cq_1");
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ restaurantId: "A", q: "Burger", source: "VOICE", resultCount: 1, matchedItemIds: ["a1"] });
    expect(JSON.stringify(logs[0])).not.toContain("9.9.9.9");
  });

  it("still answers when logging fails", async () => {
    const { deps } = setup();
    deps.logQuery = async () => {
      throw new Error("db down");
    };
    const res = await handleAssistant({ body: { q: "burger" }, ip: "x", restaurant: tenant("A"), deps });
    expect(res.status).toBe(200);
    expect((res.json as { queryId: string | null }).queryId).toBeNull();
  });

  it("does not send the parsed intent to the browser", async () => {
    const { deps } = setup();
    const res = await handleAssistant({ body: { q: "burger" }, ip: "x", restaurant: tenant("A"), deps });
    expect(Object.keys(res.json as object).sort()).toEqual(["answer", "chips", "notices", "queryId", "results", "total"]);
  });
});

describe("show more", () => {
  it("returns the total, honors limit, and does not log a repeat", async () => {
    const { deps, logs } = setup();
    const many = Array.from({ length: 25 }, (_, i) => item(`a${i}`, `Alpha ${i}`));
    deps.loadData = async () => ({ items: many, vocab: buildVocab(many), faq: [], popularity: {} });
    const first = await handleAssistant({ body: { q: "alpha" }, ip: "x", restaurant: tenant("A"), deps });
    const f = first.json as { results: unknown[]; total: number };
    expect(f.results).toHaveLength(10);
    expect(f.total).toBe(25);
    const more = await handleAssistant({ body: { q: "alpha", limit: 20 }, ip: "x", restaurant: tenant("A"), deps });
    const m = more.json as { results: unknown[]; total: number; queryId: string | null };
    expect(m.results).toHaveLength(20);
    expect(m.queryId).toBeNull();
    expect(logs).toHaveLength(1);
  });

  it("rejects an out-of-range limit", async () => {
    const { deps } = setup();
    for (const limit of [0, 51, 2.5, "10"]) {
      const res = await handleAssistant({ body: { q: "alpha", limit }, ip: "x", restaurant: tenant("A"), deps });
      expect(res.status).toBe(400);
    }
  });
});

describe("createRateLimiter", () => {
  it("opens again once the window passes", () => {
    let now = 0;
    const l = createRateLimiter({ limit: 2, windowMs: 1000, now: () => now });
    expect(l.check("k").ok).toBe(true);
    expect(l.check("k").ok).toBe(true);
    expect(l.check("k").ok).toBe(false);
    now = 1001;
    expect(l.check("k").ok).toBe(true);
  });
});

describe("row mapping", () => {
  const row = {
    id: "1",
    slug: "s",
    name: "Pizza",
    description: "Mains. Cheesy and hot",
    imageUrl: null,
    basePriceCents: 1500,
    category: "Mains",
    dietaryTags: ["halal"],
    keywords: [],
    ingredients: [],
    kidFriendly: false,
    requiredChoices: [],
    sortOrder: 0,
    options: [{ id: "o1", name: "Olives" }],
    sizes: [] as { priceCents: number }[],
  };

  it("strips the category prefix from descriptions", () => {
    expect(stripCategoryPrefix("Mains. Cheesy and hot")).toBe("Cheesy and hot");
    expect(stripCategoryPrefix(null)).toBeNull();
  });

  it("uses the lowest size price and flags a choice", () => {
    const sized = toAssistantItem({ ...row, sizes: [{ priceCents: 1800 }, { priceCents: 1200 }] });
    expect(sized.priceCents).toBe(1200);
    expect(sized.fromPrice).toBe(true);
    expect(sized.needsChoice).toBe(true);
    const plain = toAssistantItem(row);
    expect(plain.priceCents).toBe(1500);
    expect(plain.needsChoice).toBe(false);
    expect(toAssistantItem({ ...row, requiredChoices: ["Beef", "Chicken"] }).needsChoice).toBe(true);
    expect(plain.removals).toEqual([{ id: "o1", name: "Olives" }]);
  });

  it("ignores a malformed FAQ instead of failing", () => {
    expect(parseFaq([{ topic: "hours", patterns: ["hours"], answer: "9 to 5" }])).toHaveLength(1);
    expect(parseFaq("nope")).toEqual([]);
    expect(parseFaq(null)).toEqual([]);
    expect(parseFaq([{ topic: "", answer: "" }])).toEqual([]);
  });
});
