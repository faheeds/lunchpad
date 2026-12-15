import type { AssistantItem, FaqEntry, Vocab } from "./types";
import { canonicalText, synonymPhrases } from "./synonyms";
import { normalizeTag } from "./text";

const MIN_WORD = 3;

/**
 * Builds the per-tenant vocabulary the parser matches against: option names,
 * ingredients, dietary tags, categories and keywords, plus the shared
 * synonym table. Cheap enough to rebuild when the tenant's menu cache expires.
 */
export function buildVocab(items: AssistantItem[], faq: FaqEntry[] = []): Vocab {
  const categories = new Set<string>();
  const dietaryTags = new Set<string>();
  const removalWords = new Set<string>();
  const foodPhrases = new Set<string>(synonymPhrases());
  const knownWords = new Set<string>();
  const categoryWords = new Set<string>();

  const addWords = (text: string | null | undefined, into: Set<string> = knownWords) => {
    if (!text) return;
    for (const w of canonicalText(text).split(" ")) {
      if (w.length >= MIN_WORD) into.add(w);
    }
  };

  for (const it of items) {
    if (it.category) {
      categories.add(it.category);
      addWords(it.category);
      addWords(it.category, categoryWords);
    }
    for (const t of it.dietaryTags) {
      const n = normalizeTag(t);
      if (n) dietaryTags.add(n);
    }
    for (const r of it.removals) {
      const c = canonicalText(r.name);
      if (c) {
        removalWords.add(c);
        foodPhrases.add(c);
      }
      addWords(r.name);
    }
    for (const ing of it.ingredients) {
      const c = canonicalText(ing);
      if (c) foodPhrases.add(c);
      addWords(ing);
    }
    for (const k of it.keywords) addWords(k);
    addWords(it.name);
    addWords(it.description);
  }

  return {
    categories: Array.from(categories),
    dietaryTags: Array.from(dietaryTags),
    removalWords,
    foodPhrases,
    knownWords,
    categoryWords,
    items: items.map((it) => ({
      id: it.id,
      names: Array.from(new Set([it.name, ...it.keywords].map(canonicalText).filter(Boolean))),
    })),
    faq,
  };
}
