/**
 * Shared types for the menu assistant. The engine in this folder is pure
 * (no database, no network): it takes already-loaded tenant data and a
 * question and returns a structured answer. See data.ts for loading.
 */

export type AssistantSource = "TEXT" | "VOICE" | "CHIP";

export type RemovalOption = { id: string; name: string };

/** One active menu item, flattened for searching. */
export type AssistantItem = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  category: string | null;
  /** Cheapest price in cents (the lowest size price when the item has sizes). */
  priceCents: number;
  /** True when the item has more than one size, so the UI shows "From $X". */
  fromPrice: boolean;
  /** True when the order page must show a picker (required choice or sizes). */
  needsChoice: boolean;
  dietaryTags: string[];
  /** Owner-added search words and synonyms. */
  keywords: string[];
  /** Fixed ingredients that cannot be removed. */
  ingredients: string[];
  kidFriendly: boolean;
  /** REMOVAL options: ingredients the customer can ask to leave out. */
  removals: RemovalOption[];
  sortOrder: number;
};

/** Owner-written FAQ entry (Restaurant.assistantFaq). */
export type FaqEntry = { topic: string; patterns: string[]; answer: string };

/** The restaurant facts the answer templates need. */
export type RestaurantInfo = {
  name: string;
  contactPhone: string | null;
  contactEmail: string | null;
  deliveryEnabled: boolean;
  allergenNotice: string | null;
};

/** Per-tenant vocabulary the parser matches against. Built by buildVocab(). */
export type Vocab = {
  categories: string[];
  /** Normalized dietary tags in use on this menu ("gluten free", "halal"). */
  dietaryTags: string[];
  /** Canonical names of REMOVAL options. */
  removalWords: Set<string>;
  /** Canonical food phrases: removal options, ingredients, synonyms. */
  foodPhrases: Set<string>;
  /** Canonical single words that appear anywhere on this menu. */
  knownWords: Set<string>;
  /** Canonical words that make up category names ("burger", "sandwich"). */
  categoryWords: Set<string>;
  /** Canonical names a customer can use to ask for one item (name + keywords). */
  items: { id: string; names: string[] }[];
  faq: FaqEntry[];
};

/** What the parser understood from a question. */
export type Intent = {
  raw: string;
  normalized: string;
  /** Canonical words to leave out (singular, synonym heads). */
  exclude: string[];
  /** The customer's own words for `exclude`, for the answer line. */
  excludeLabels: string[];
  /** True when the customer mentioned an allergy (shows the safety notice). */
  allergy: boolean;
  /** Normalized dietary tags to require. */
  tags: string[];
  maxPriceCents: number | null;
  /** "cheap" / "budget": the cheapest third of the menu. */
  cheap: boolean;
  /** Matching category names (a word like "salad" can match more than one). */
  categories: string[];
  sort: "popular" | null;
  kidFriendly: boolean;
  itemIds: string[];
  faq: string | null;
  outOfScope: boolean;
  /** Leftover words that exist on this menu, used for text search. */
  freeText: string[];
  /** The customer's own spelling of `freeText`, for the answer line. */
  freeTextLabels: string[];
  /** Leftover words that match nothing (logged for owner insights). */
  unmatched: string[];
};

export type MatchKind = "EXACT" | "MADE_WITHOUT";

export type AssistantResultItem = {
  itemId: string;
  slug: string;
  name: string;
  priceCents: number;
  fromPrice: boolean;
  imageUrl: string | null;
  match: MatchKind;
  /** Display names of the removals applied, e.g. ["Pickles", "Onions"]. */
  appliedRemovals: string[];
  /** MenuOption ids for the order link's remove= parameter. */
  removeOptionIds: string[];
  needsChoice: boolean;
};

export type AssistantNotice =
  | { kind: "ALLERGEN"; text: string; contactPhone: string | null }
  | { kind: "OUT_OF_SCOPE"; text: string };

export type AssistantResponse = {
  /** How many items matched in all; `results` may be capped below this. */
  total: number;
  answer: string;
  results: AssistantResultItem[];
  notices: AssistantNotice[];
  chips: string[];
  intent: Intent;
};
