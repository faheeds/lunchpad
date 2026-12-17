/**
 * rank(items, intent, popularity) -> RankOutcome
 *
 * Every active item lands in one of three groups for the parsed intent:
 *   EXACT         passes every filter exactly as served
 *   MADE_WITHOUT  every excluded word can be removed with a REMOVAL option
 *   (excluded)    an excluded word is fixed in the item, or a hard filter fails
 * Then each group is ordered. If nothing survives, price and then category
 * filters are relaxed one at a time so the customer never gets a dead end.
 */
import type { AssistantItem, Intent, MatchKind, RemovalOption } from "./types";
import { canonicalText, containsPhrase, expandTerms } from "./synonyms";
import { normalizeTag } from "./text";

export type RankedItem = {
  item: AssistantItem;
  match: MatchKind;
  appliedRemovals: RemovalOption[];
};

export type RankOutcome = {
  exact: RankedItem[];
  madeWithout: RankedItem[];
  /** Which filter was dropped to find results, if any. */
  relaxed: "price" | "category" | null;
};

type Options = { ignorePrice: boolean; ignoreCategory: boolean };

type Classified =
  | { kind: "EXACT" }
  | { kind: "MADE_WITHOUT"; removals: RemovalOption[] }
  | { kind: "EXCLUDED" };

function itemText(item: AssistantItem) {
  return {
    // Fixed: cannot be removed
    fixed: canonicalText([item.name, item.description ?? "", ...item.ingredients].join(" ")),
    fixedNameAndIngredients: canonicalText([item.name, ...item.ingredients].join(" ")),
  };
}

function classify(item: AssistantItem, exclude: string[]): Classified {
  if (exclude.length === 0) return { kind: "EXACT" };
  const text = itemText(item);
  const removals = new Map<string, RemovalOption>();
  for (const word of exclude) {
    const terms = expandTerms(word);
    const inNameOrIngredients = terms.some((t) => containsPhrase(text.fixedNameAndIngredients, t));
    if (inNameOrIngredients) return { kind: "EXCLUDED" };
    const covering = item.removals.filter((r) => {
      const c = canonicalText(r.name);
      return terms.some((t) => containsPhrase(c, t));
    });
    covering.forEach((r) => removals.set(r.id, r));
    const inDescription = terms.some((t) => containsPhrase(text.fixed, t));
    if (inDescription && covering.length === 0) return { kind: "EXCLUDED" };
  }
  return removals.size > 0
    ? { kind: "MADE_WITHOUT", removals: Array.from(removals.values()) }
    : { kind: "EXACT" };
}

function hasTag(item: AssistantItem, want: string): boolean {
  const tags = item.dietaryTags.map(normalizeTag);
  if (tags.includes(want)) return true;
  return want === "vegetarian" && tags.includes("vegan");
}

function cheapThreshold(items: AssistantItem[]): number {
  const prices = items.map((i) => i.priceCents).sort((a, b) => a - b);
  if (prices.length === 0) return 0;
  return prices[Math.floor((prices.length - 1) / 3)];
}

function textScore(item: AssistantItem, words: string[]): number {
  if (words.length === 0) return 0;
  const hay = canonicalText(
    [item.name, item.description ?? "", item.category ?? "", ...item.keywords, ...item.ingredients].join(" "),
  );
  return words.filter((w) => containsPhrase(hay, w)).length;
}

function evaluate(
  items: AssistantItem[],
  intent: Intent,
  popularity: Record<string, number>,
  opts: Options,
): { exact: RankedItem[]; madeWithout: RankedItem[] } {
  const cheapMax = intent.cheap ? cheapThreshold(items) : null;
  const categories = intent.categories.map((c) => c.toLowerCase());
  const onlyText =
    intent.freeText.length > 0 &&
    intent.exclude.length === 0 &&
    intent.tags.length === 0 &&
    intent.categories.length === 0 &&
    intent.itemIds.length === 0 &&
    intent.maxPriceCents === null &&
    !intent.cheap &&
    !intent.kidFriendly;

  const scored: { r: RankedItem; text: number; lookup: number; pop: number }[] = [];
  for (const item of items) {
    if (intent.itemIds.length > 0 && !intent.itemIds.includes(item.id)) continue;
    if (intent.tags.some((t) => !hasTag(item, t))) continue;
    if (intent.kidFriendly && !item.kidFriendly) continue;
    if (!opts.ignoreCategory && categories.length > 0) {
      if (!item.category || !categories.includes(item.category.toLowerCase())) continue;
    }
    if (!opts.ignorePrice) {
      if (intent.maxPriceCents !== null && item.priceCents > intent.maxPriceCents) continue;
      if (cheapMax !== null && item.priceCents > cheapMax) continue;
    }
    const text = textScore(item, intent.freeText);
    if (onlyText && text === 0) continue;
    const c = classify(item, intent.exclude);
    if (c.kind === "EXCLUDED") continue;
    scored.push({
      r:
        c.kind === "EXACT"
          ? { item, match: "EXACT", appliedRemovals: [] }
          : { item, match: "MADE_WITHOUT", appliedRemovals: c.removals },
      text,
      lookup: intent.itemIds.includes(item.id) ? 1 : 0,
      pop: popularity[item.id] ?? 0,
    });
  }

  const byPopularity = intent.sort === "popular";
  scored.sort((a, b) => {
    if (a.lookup !== b.lookup) return b.lookup - a.lookup;
    if (byPopularity && a.pop !== b.pop) return b.pop - a.pop;
    if (a.text !== b.text) return b.text - a.text;
    if (a.pop !== b.pop) return b.pop - a.pop;
    if (a.r.item.sortOrder !== b.r.item.sortOrder) return a.r.item.sortOrder - b.r.item.sortOrder;
    return a.r.item.name.localeCompare(b.r.item.name);
  });

  return {
    exact: scored.filter((s) => s.r.match === "EXACT").map((s) => s.r),
    madeWithout: scored.filter((s) => s.r.match === "MADE_WITHOUT").map((s) => s.r),
  };
}

export function rank(
  items: AssistantItem[],
  intent: Intent,
  popularity: Record<string, number> = {},
): RankOutcome {
  let out = evaluate(items, intent, popularity, { ignorePrice: false, ignoreCategory: false });
  let relaxed: RankOutcome["relaxed"] = null;
  const empty = () => out.exact.length + out.madeWithout.length === 0;

  if (empty() && (intent.maxPriceCents !== null || intent.cheap)) {
    out = evaluate(items, intent, popularity, { ignorePrice: true, ignoreCategory: false });
    if (!empty()) relaxed = "price";
  }
  if (empty() && intent.categories.length > 0) {
    out = evaluate(items, intent, popularity, { ignorePrice: true, ignoreCategory: true });
    if (!empty()) relaxed = "category";
  }
  if (relaxed === "price") {
    // "Nothing under $8. The closest are:" -> nearest price first.
    const byPrice = (a: RankedItem, b: RankedItem) => a.item.priceCents - b.item.priceCents;
    out = { exact: [...out.exact].sort(byPrice), madeWithout: [...out.madeWithout].sort(byPrice) };
  }
  return { ...out, relaxed };
}
