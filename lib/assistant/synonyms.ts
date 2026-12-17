/**
 * Shared synonym data. Owners extend this per item with MenuItem.keywords.
 *
 * Every phrase is run through the same singularizer as the text it is
 * matched against, so list the singular form ("pickle", not "pickles").
 * The first entry of a group is its canonical "head".
 */
import { singularize, stripDiacritics, tokenize } from "./text";

export const SYNONYM_GROUPS: string[][] = [
  ["onion", "red onion", "white onion", "green onion", "spring onion", "scallion"],
  ["pickle", "gherkin", "dill pickle"],
  ["fry", "french fry", "chip"],
  ["mayo", "mayonnaise"],
  ["ketchup", "catsup"],
  ["bbq", "barbecue", "bbq sauce", "barbecue sauce"],
  ["jalapeno", "jalapeno pepper"],
  ["cheese", "cheddar", "cheddar cheese", "american", "american cheese", "swiss", "swiss cheese", "provolone", "mozzarella", "pepper jack", "jack cheese"],
  ["burger", "hamburger"],
  ["sandwich", "sando"],
  ["drink", "beverage"],
  ["soda", "pop", "soft drink"],
];

/** Phrases an allergy or exclusion word also rules out. Singular, lowercase. */
export const ALLERGEN_EXPANSIONS: Record<string, string[]> = {
  nut: ["peanut", "almond", "cashew", "walnut", "pecan", "pistachio", "hazelnut", "tree nut"],
  peanut: ["peanut"],
  dairy: ["milk", "cheese", "butter", "cream", "yogurt", "whey"],
  milk: ["milk", "cheese", "butter", "cream", "yogurt", "whey"],
  lactose: ["milk", "cheese", "butter", "cream", "yogurt", "whey"],
  gluten: ["wheat", "flour", "bun", "bread", "tortilla", "pita", "noodle", "pasta"],
  wheat: ["wheat", "flour", "bun", "bread", "tortilla", "pita", "noodle", "pasta"],
  shellfish: ["shrimp", "crab", "lobster", "clam", "oyster", "scallop", "mussel"],
  egg: ["egg", "mayo"],
  soy: ["tofu", "edamame", "soy sauce"],
  fish: ["salmon", "tuna", "cod", "anchovy"],
};

/** Words a customer might use for a dietary tag -> the normalized tag. */
export const DIETARY_ALIASES: Record<string, string> = {
  veggie: "vegetarian",
  vegetarian: "vegetarian",
  vegan: "vegan",
  "plant based": "vegan",
  halal: "halal",
  kosher: "kosher",
  spicy: "spicy",
};

/** Built-in FAQ topics. Owner FAQ entries are checked first. */
export const BUILTIN_FAQ: { topic: string; patterns: string[] }[] = [
  { topic: "hours", patterns: ["hours", "opening hours", "what time", "when are you open", "open on", "closing time", "when do you close", "when do you open"] },
  { topic: "contact", patterns: ["phone number", "phone", "call you", "contact", "email address", "reach you"] },
  { topic: "delivery", patterns: ["delivery", "deliver", "do you deliver"] },
  { topic: "cutoff", patterns: ["cut off", "cutoff", "order deadline", "order by", "last order", "deadline"] },
];

// ── canonical text ──────────────────────────────────────────────────────

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function canonWords(s: string): string {
  return tokenize(stripDiacritics(s)).map(singularize).join(" ");
}

type Rule = { re: RegExp; head: string };
const RULES: Rule[] = [];
const HEADS = new Set<string>();
const MEMBERS = new Set<string>();

for (const group of SYNONYM_GROUPS) {
  const head = canonWords(group[0]);
  HEADS.add(head);
  MEMBERS.add(head);
  for (const member of group.slice(1)) {
    const phrase = canonWords(member);
    MEMBERS.add(phrase);
    if (phrase !== head) {
      RULES.push({ re: new RegExp(`(?<= )${escapeRe(phrase)}(?= )`, "g"), head });
    }
  }
}
// Longest phrases first so "american cheese" wins over "american".
RULES.sort((a, b) => b.re.source.length - a.re.source.length);

/**
 * Lowercase, drop punctuation, singularize each word and collapse synonyms
 * to their group head: "Red Onions" -> "onion", "French Fries" -> "fry".
 */
export function canonicalText(s: string): string {
  let t = ` ${canonWords(s)} `;
  for (const { re, head } of RULES) t = t.replace(re, head);
  return t.replace(/\s+/g, " ").trim();
}

/** True when `phrase` (already canonical) appears as whole words in `canon`. */
export function containsPhrase(canon: string, phrase: string): boolean {
  if (!phrase) return false;
  return ` ${canon} `.includes(` ${phrase} `);
}

/** All canonical phrases a word stands for, including itself. */
export function expandTerms(canonWord: string): string[] {
  const extra = ALLERGEN_EXPANSIONS[canonWord] ?? [];
  return Array.from(new Set([canonWord, ...extra.map(canonicalText)]));
}

/** Every phrase the synonym table knows (heads and members), canonical. */
export function synonymPhrases(): string[] {
  return Array.from(MEMBERS);
}
