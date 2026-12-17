/**
 * respond(...) turns a ranked outcome into the customer-facing answer:
 * one template-built sentence, up to 10 results, notices and chips.
 * All text comes from templates and the tenant's own data (no AI).
 */
import type {
  AssistantItem,
  AssistantNotice,
  AssistantResponse,
  AssistantResultItem,
  FaqEntry,
  Intent,
  RestaurantInfo,
} from "./types";
import type { RankOutcome, RankedItem } from "./rank";
import { formatDollars, normalizeTag, titleCase } from "./text";

export const MAX_RESULTS = 10;

export const DEFAULT_ALLERGEN_NOTICE =
  "Please tell us about any allergies when you order. Our kitchen handles common allergens, so we can't guarantee an item is free of them.";

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

function joinList(words: string[]): string {
  if (words.length <= 1) return words.join("");
  if (words.length === 2) return `${words[0]} or ${words[1]}`;
  return `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}`;
}

function toResult(r: RankedItem): AssistantResultItem {
  return {
    itemId: r.item.id,
    slug: r.item.slug,
    name: r.item.name,
    priceCents: r.item.priceCents,
    fromPrice: r.item.fromPrice,
    imageUrl: r.item.imageUrl,
    match: r.match,
    appliedRemovals: r.appliedRemovals.map((x) => x.name),
    removeOptionIds: r.appliedRemovals.map((x) => x.id),
    needsChoice: r.item.needsChoice,
  };
}

function contactLine(r: RestaurantInfo): string {
  if (r.contactPhone) return ` You can reach ${r.name} at ${r.contactPhone}.`;
  if (r.contactEmail) return ` You can reach ${r.name} at ${r.contactEmail}.`;
  return "";
}

function faqAnswer(topic: string, faq: FaqEntry[], r: RestaurantInfo): string {
  const own = faq.find((e) => e.topic === topic);
  if (own) return own.answer;
  switch (topic) {
    case "hours":
      return `I don't have ${r.name}'s hours here.${contactLine(r) || " Please contact the restaurant."}`;
    case "contact":
      return contactLine(r).trim() || `I don't have contact details for ${r.name} yet.`;
    case "delivery":
      return r.deliveryEnabled
        ? "Yes, delivery is available. Choose delivery at checkout."
        : `${r.name} doesn't offer delivery through this site.${contactLine(r)}`;
    case "cutoff":
      return "Each order page shows its cut-off time. Orders close at that time.";
    default:
      return `I don't have an answer for that.${contactLine(r)}`;
  }
}

function describeFilters(intent: Intent): string {
  const parts: string[] = [];
  if (intent.tags.length) parts.push(intent.tags.join(" "));
  if (intent.kidFriendly) parts.push("kid-friendly");
  return parts.join(" ");
}

function priceText(intent: Intent): string {
  if (intent.maxPriceCents !== null) return ` under ${formatDollars(intent.maxPriceCents)}`;
  if (intent.cheap) return " in the budget range";
  return "";
}

function buildChips(items: AssistantItem[], intent: Intent): string[] {
  const chips: string[] = [];
  if (intent.sort !== "popular") chips.push("Popular");
  if (intent.maxPriceCents === null && items.filter((i) => i.priceCents <= 1000).length >= 3) {
    chips.push("Under $10");
  }
  const freq = new Map<string, number>();
  for (const it of items) {
    for (const t of it.dietaryTags) {
      const n = normalizeTag(t);
      if (n) freq.set(n, (freq.get(n) ?? 0) + 1);
    }
  }
  Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([t]) => t)
    .filter((t) => !intent.tags.includes(t))
    .slice(0, 3)
    .forEach((t) => chips.push(titleCase(t)));
  if (!intent.kidFriendly && items.some((i) => i.kidFriendly)) chips.push("Kids");
  return chips.slice(0, 6);
}

export function respond(args: {
  intent: Intent;
  outcome: RankOutcome;
  items: AssistantItem[];
  faq: FaqEntry[];
  restaurant: RestaurantInfo;
  /** Most results to return; defaults to MAX_RESULTS. */
  limit?: number;
}): AssistantResponse {
  const { intent, outcome, items, faq, restaurant } = args;
  const notices: AssistantNotice[] = [];
  const chips = buildChips(items, intent);
  const base = { intent, chips, notices, total: 0 };

  if (intent.allergy) {
    notices.push({
      kind: "ALLERGEN",
      text: restaurant.allergenNotice?.trim() || DEFAULT_ALLERGEN_NOTICE,
      contactPhone: restaurant.contactPhone,
    });
  }

  if (intent.faq) {
    return { ...base, answer: faqAnswer(intent.faq, faq, restaurant), results: [] };
  }

  if (intent.outOfScope) {
    const text =
      "I can help with this menu. Try \"no onions\", \"under $10\", \"popular\" or a dish name.";
    notices.push({ kind: "OUT_OF_SCOPE", text });
    return { ...base, answer: text, results: [] };
  }

  const ranked = [...outcome.exact, ...outcome.madeWithout];
  const results = ranked.slice(0, args.limit ?? MAX_RESULTS).map(toResult);
  const without = joinList(intent.excludeLabels);

  if (ranked.length === 0) {
    let answer = "I couldn't find a match for that. Try different words, or browse the full menu.";
    const missingTag = intent.tags.find((t) => !items.some((i) => i.dietaryTags.map(normalizeTag).includes(t)));
    if (missingTag) {
      answer = `No items are tagged ${missingTag} yet. Try another filter, or browse the full menu.`;
    } else if (intent.exclude.length > 0) {
      answer = `I couldn't find anything without ${without}. Try fewer filters, or ask the restaurant.${contactLine(restaurant)}`;
    }
    return { ...base, answer, results: [] };
  }

  let answer: string;
  if (outcome.relaxed === "price") {
    answer = `Nothing${priceText(intent)}. The closest are:`;
  } else if (outcome.relaxed === "category") {
    answer = `Nothing in ${joinList(intent.categories)} matches. Here are the closest items:`;
  } else if (intent.exclude.length > 0) {
    const e = outcome.exact.length;
    const m = outcome.madeWithout.length;
    const them = intent.exclude.length === 1 ? "it" : "them";
    if (e > 0 && m > 0) {
      answer = `${e} ${plural(e, "item has", "items have")} no ${without}. ${m} more can be made without ${them}.`;
    } else if (e > 0) {
      answer = `${e} ${plural(e, "item has", "items have")} no ${without}.`;
    } else {
      answer = `${m} ${plural(m, "item can", "items can")} be made without ${without}.`;
    }
  } else if (intent.itemIds.length > 0 && ranked.length === 1) {
    answer = `Here's ${ranked[0].item.name}.`;
  } else if (
    intent.freeText.length > 0 &&
    intent.tags.length === 0 &&
    intent.categories.length === 0 &&
    intent.maxPriceCents === null &&
    !intent.cheap &&
    !intent.kidFriendly
  ) {
    answer = `${ranked.length} ${plural(ranked.length, "item matches", "items match")} "${intent.freeTextLabels.join(" ")}".`;
  } else if (intent.sort === "popular") {
    const filters = describeFilters(intent);
    answer = `Our most popular ${filters ? filters + " " : ""}${plural(ranked.length, "item", "items")}${priceText(intent)}:`;
  } else {
    const filters = describeFilters(intent);
    answer = `${ranked.length} ${filters ? filters + " " : ""}${plural(ranked.length, "item", "items")}${priceText(intent)}.`;
  }

  return { ...base, answer, results, total: ranked.length };
}
