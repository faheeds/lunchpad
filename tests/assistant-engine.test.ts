import { describe, expect, it } from "vitest";
import { answerQuestion, buildVocab, parse } from "@/lib/assistant";
import type { AssistantItem, FaqEntry } from "@/lib/assistant";
import { levenshtein, normalizeInput } from "@/lib/assistant/text";
import { BURGER_MENU, POPULARITY, RESTAURANT } from "./fixtures/assistant-menu";
import medina from "./fixtures/medina-menu.json";

const ask = (q: string, extra: { faq?: FaqEntry[]; items?: AssistantItem[] } = {}) =>
  answerQuestion({
    q,
    items: extra.items ?? BURGER_MENU,
    faq: extra.faq,
    popularity: POPULARITY,
    restaurant: RESTAURANT,
  });

const names = (r: ReturnType<typeof ask>) => r.results.map((x) => x.name);

describe("normalizeInput", () => {
  it("expands contractions, number words and filler", () => {
    expect(normalizeInput("Can I get something under TEN dollars?")).toBe("under 10 dollars");
    expect(normalizeInput("I don't like onions")).toBe("i do not like onions");
    expect(normalizeInput("dont like onions")).toBe("do not like onions");
    expect(normalizeInput("gluten-free")).toBe("gluten free");
  });
});

describe("levenshtein", () => {
  it("counts an adjacent swap as one edit", () => {
    expect(levenshtein("smahs", "smash", 2)).toBe(1);
    expect(levenshtein("fries", "fry", 2)).toBeGreaterThan(2);
    expect(levenshtein("abcdef", "uvwxyz", 2)).toBeGreaterThan(2);
  });
});

describe("removals", () => {
  it('"no pickles or onions" splits the list and never returns an item with fixed onions', () => {
    const r = ask("no pickles or onions");
    expect(r.intent.exclude).toEqual(["pickle", "onion"]);
    expect(names(r)).not.toContain("Onion Rings");
    const smash = r.results.find((x) => x.name === "Single Smash Burger");
    expect(smash?.match).toBe("MADE_WITHOUT");
    expect(smash?.appliedRemovals).toEqual(["Pickles", "Onions"]);
    expect(smash?.removeOptionIds).toEqual(["opt-pickles", "opt-onions"]);
    expect(names(r)).toContain("Cola");
    expect(r.results.find((x) => x.name === "Cola")?.match).toBe("EXACT");
    expect(r.answer).toMatch(/no pickles or onions/);
  });

  it("puts exact matches ahead of made-without matches", () => {
    const r = ask("no onions");
    const firstMade = r.results.findIndex((x) => x.match === "MADE_WITHOUT");
    const lastExact = r.results.map((x) => x.match).lastIndexOf("EXACT");
    expect(firstMade).toBeGreaterThan(lastExact);
  });

  it("understands different phrasings and synonyms", () => {
    for (const q of ["without onions", "hold the onions", "I don't like red onions", "dont like onion", "no onion and no pickle"]) {
      expect(parse(q, buildVocab(BURGER_MENU)).exclude).toContain("onion");
    }
    expect(parse("no onion and no pickle", buildVocab(BURGER_MENU)).exclude).toEqual(["onion", "pickle"]);
  });

  it("matches a removal option through a synonym (cheese -> cheddar)", () => {
    const items: AssistantItem[] = [
      { ...BURGER_MENU[0], id: "x", removals: [{ id: "o1", name: "Cheddar" }] },
    ];
    const r = ask("no cheese", { items });
    expect(r.results[0].appliedRemovals).toEqual(["Cheddar"]);
  });
});

describe("allergies", () => {
  it('"allergic to peanuts" always shows the allergen notice with the phone', () => {
    const r = ask("I am allergic to peanuts");
    const notice = r.notices.find((n) => n.kind === "ALLERGEN");
    expect(notice).toBeTruthy();
    expect(notice && notice.kind === "ALLERGEN" && notice.contactPhone).toBe("555-0100");
    expect(names(r)).not.toContain("Peanut Butter Shake");
  });

  it("recognises other phrasings", () => {
    for (const q of ["peanut allergy", "nut free", "I have a peanut allergy"]) {
      const r = ask(q);
      expect(r.notices.some((n) => n.kind === "ALLERGEN")).toBe(true);
      expect(names(r)).not.toContain("Peanut Butter Shake");
    }
  });

  it("uses the restaurant's own allergen line when set", () => {
    const r = answerQuestion({
      q: "nut allergy",
      items: BURGER_MENU,
      restaurant: { ...RESTAURANT, allergenNotice: "Call before you order." },
    });
    expect(r.notices[0]).toMatchObject({ kind: "ALLERGEN", text: "Call before you order." });
  });

  it("understands 'intolerant', 'intolerance' and 'celiac' like 'gluten free'", () => {
    for (const q of ["I am gluten intolerant. What can I order?", "gluten intolerance", "I'm celiac", "lactose intolerant"]) {
      const r = ask(q);
      expect(r.answer).not.toMatch(/I can help with this menu/);
      expect(r.notices.some((n) => n.kind === "ALLERGEN")).toBe(true);
    }
    expect(names(ask("I am gluten intolerant. What can I order?"))).toEqual(["Garden Salad"]);
  });

  it("treats a menu tag as the answer to 'gluten free'", () => {
    const r = ask("gluten free");
    expect(names(r)).toEqual(["Garden Salad"]);
    expect(r.notices.some((n) => n.kind === "ALLERGEN")).toBe(true);
  });
});

describe("price, audience and tags", () => {
  it('"something under ten dollars for my kid" parses to 1000 cents + kid-friendly', () => {
    const i = parse("something under ten dollars for my kid", buildVocab(BURGER_MENU));
    expect(i.maxPriceCents).toBe(1000);
    expect(i.kidFriendly).toBe(true);
    expect(names(ask("something under ten dollars for my kid"))).toEqual(["French Fries"]);
  });

  it("filters by dietary tag, treating vegan as vegetarian", () => {
    expect(names(ask("halal")).sort()).toEqual(["4pc Chicken Wings", "Single Smash Burger", "Veggie Burger"]);
    expect(names(ask("vegetarian"))).toContain("Garden Salad");
  });

  it('"cheap" means the cheapest third of the menu', () => {
    const r = ask("cheap");
    expect(r.results.length).toBeGreaterThan(0);
    expect(Math.max(...r.results.map((x) => x.priceCents))).toBeLessThanOrEqual(599);
  });

  it("uses the cheapest size for 'from' priced items", () => {
    expect(names(ask("under $15"))).toContain("Combo Burger");
  });
});

describe("popularity and item lookup", () => {
  it('"popular" orders by 60-day order count', () => {
    expect(names(ask("popular")).slice(0, 3)).toEqual(["4pc Chicken Wings", "Single Smash Burger", "Veggie Burger"]);
  });

  it("finds an item by keyword, with a typo", () => {
    expect(names(ask("smash"))).toEqual(["Single Smash Burger"]);
    expect(names(ask("smahs burger"))).toEqual(["Single Smash Burger"]);
  });

  it("searches the words on the menu when nothing else matches", () => {
    const r = ask("chicken");
    expect(names(r)).toEqual(["4pc Chicken Wings"]);
    expect(r.answer).toMatch(/"chicken"/);
  });
});

describe("FAQ and out of scope", () => {
  it("answers built-in topics from restaurant data", () => {
    expect(ask("do you deliver").answer).toMatch(/doesn't offer delivery/);
    expect(ask("what time do you open").results).toHaveLength(0);
    expect(ask("what is your phone number").answer).toMatch(/555-0100/);
  });

  it("prefers the owner's FAQ answers", () => {
    const faq: FaqEntry[] = [{ topic: "parking", patterns: ["parking", "where do i park"], answer: "Free lot behind the shop." }];
    expect(ask("is there parking", { faq }).answer).toBe("Free lot behind the shop.");
    const hours: FaqEntry[] = [{ topic: "hours", patterns: ["hours"], answer: "Mon-Fri 11 to 2." }];
    expect(ask("what are your hours", { faq: hours }).answer).toBe("Mon-Fri 11 to 2.");
  });

  it("does not hijack food questions that contain an FAQ word", () => {
    expect(names(ask("burger delivery under $12")).length).toBeGreaterThan(0);
  });

  it("says what it can do for unrelated questions", () => {
    const r = ask("what is the weather");
    expect(r.intent.outOfScope).toBe(true);
    expect(r.notices.some((n) => n.kind === "OUT_OF_SCOPE")).toBe(true);
    expect(r.results).toHaveLength(0);
  });
});

describe("never a dead end", () => {
  const questions = [
    "under $2",
    "vegetarian drinks",
    "halal pizza",
    "no beef no chicken no cheese no onion no pickle no lettuce no tomato no peanut",
    "kosher",
    "gluten free burger without pickles",
    "zzzz",
    "",
    "no",
  ];
  it.each(questions)("always returns a sentence to show for %j", (q) => {
    const r = ask(q);
    expect(r.answer.length).toBeGreaterThan(10);
    expect(r.chips.length).toBeGreaterThan(0);
  });

  it("relaxes price first and sorts the closest by price", () => {
    const r = ask("under $2");
    expect(r.answer).toBe("Nothing under $2. The closest are:");
    expect(r.results[0].name).toBe("Cola");
  });

  it("relaxes the category second", () => {
    const r = ask("vegetarian drinks");
    expect(r.answer).toMatch(/^Nothing in Drinks matches/);
    expect(r.results.length).toBeGreaterThan(0);
  });

  it("names a tag the menu doesn't use", () => {
    expect(ask("kosher").answer).toMatch(/No items are tagged kosher/);
  });

  it("caps results at 10", () => {
    const many: AssistantItem[] = Array.from({ length: 30 }, (_, i) => ({
      ...BURGER_MENU[3],
      id: `i${i}`,
      slug: `i${i}`,
      name: `Item ${i}`,
      sortOrder: i,
    }));
    const capped = ask("sides", { items: many });
    expect(capped.results.length).toBeLessThanOrEqual(10);
    expect(capped.total).toBe(30);
  });
});

describe("real menu fixture (Medina)", () => {
  type Opt = { n: string; t: string };
  const items: AssistantItem[] = (medina as { name: string; category: string; price: number; active: boolean; choices: string[]; opts: Opt[] }[])
    .filter((m) => m.active)
    .map((m, i) => ({
      ...BURGER_MENU[0],
      id: `m${i}`,
      slug: `m${i}`,
      name: m.name,
      description: null,
      category: m.category,
      priceCents: m.price,
      needsChoice: m.choices.length > 0,
      dietaryTags: [],
      keywords: [],
      ingredients: [],
      kidFriendly: false,
      sortOrder: i,
      removals: m.opts.filter((o) => o.t === "REMOVAL").map((o) => ({ id: `m${i}-${o.n}`, name: o.n })),
    }));

  it("finds items that can be made without pickles", () => {
    const r = ask("no pickles", { items });
    expect(r.answer).toMatch(/can be made without/);
    expect(r.results.length).toBeGreaterThan(0);
    const burger = ask("no pickles classic cheeseburger", { items });
    expect(burger.results[0].name).toBe("Classic Cheeseburger");
  });

  it("flags items that need a choice", () => {
    const r = ask("build your own burger", { items });
    expect(r.results[0].name).toBe("Build-Your-Own Burger");
    expect(r.results[0].needsChoice).toBe(true);
  });
});

describe("speed", () => {
  it("answers a 200-item menu well under the 300 ms target", () => {
    const words = ["burger", "chicken", "salad", "wrap", "taco", "bowl", "pizza", "soup"];
    const big: AssistantItem[] = Array.from({ length: 200 }, (_, i) => ({
      ...BURGER_MENU[0],
      id: `b${i}`,
      slug: `b${i}`,
      name: `${words[i % words.length]} special ${i}`,
      description: `Fresh ${words[(i + 3) % words.length]} with sauce`,
      category: ["Mains", "Sides", "Drinks"][i % 3],
      priceCents: 500 + (i % 12) * 100,
      removals: [{ id: `o${i}`, name: "Onions" }],
      sortOrder: i,
    }));
    const vocab = buildVocab(big);
    const qs = ["no onions", "popular", "under $8 for kids", "halal burger", "chicken", "no pickles or onions", "gluten free"];
    const times: number[] = [];
    for (let n = 0; n < 140; n++) {
      const t = performance.now();
      answerQuestion({ q: qs[n % qs.length], items: big, vocab, restaurant: RESTAURANT });
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    expect(times[Math.floor(times.length * 0.95)]).toBeLessThan(100);
  });
});
