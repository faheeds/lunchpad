/**
 * parse(q, vocab) -> Intent
 *
 * A pure rules engine: no database, no network, no AI. It works by
 * repeatedly finding a kind of phrase in the question, recording what it
 * means and blanking the matched text so later rules cannot reuse it.
 *
 * Order matters: price first (so "no more than 10" is not read as the
 * removal "no"), then allergies and removals, dietary tags, sorting,
 * audience, item names, categories, and last FAQ topics.
 */
import type { FaqEntry, Intent, Vocab } from "./types";
import {
  ALLERGEN_EXPANSIONS,
  BUILTIN_FAQ,
  DIETARY_ALIASES,
  canonicalText,
  containsPhrase,
} from "./synonyms";
import { levenshtein, normalizeInput, tokenize } from "./text";

const STOPWORDS = new Set([
  "the", "and", "but", "not", "for", "with", "from", "this", "that", "them",
  "they", "its", "you", "your", "our", "can", "could", "would", "should",
  "are", "was", "were", "have", "has", "had", "does", "did", "get", "got",
  "want", "need", "like", "any", "there", "here", "what", "which", "where",
  "when", "how", "who", "also", "too", "very", "really", "just", "only",
  "more", "than", "less", "nothing", "today", "tomorrow", "menu", "item",
  "food", "meal", "lunch", "dish", "eat", "order", "dollar", "buck", "usd",
  "some", "all", "one", "off", "out", "into", "about", "need", "give",
]);

// Words that end a removal list ("no onions under 10").
const LIST_STOP = new Set([
  "under", "below", "less", "cheaper", "over", "above", "for", "with", "that",
  "but", "which", "who", "in", "on", "at", "near", "around", "between", "than",
  "from", "kid", "kids", "child", "children", "popular", "best", "cheap",
  "budget", "vegan", "vegetarian", "halal", "spicy", "only", "just", "too",
  "also", "then", "so", "because", "is", "are", "to",
]);
const SEPARATORS = new Set(["and", "or", "nor"]);
const ARTICLES = new Set(["the", "a", "an", "any", "my", "some", "of", "extra", "more"]);
// "no onion and no pickle": a repeated trigger word just continues the list.
const TRIGGER_WORDS = new Set(["no", "without", "hold", "skip", "remove", "minus", "avoid", "hate", "dislike"]);

const ALLERGY_TRIGGER =
  /\b(?:allergic to|allergy to|allergic|intolerant to|intolerant of|sensitive to|cannot have|can not have)\b/g;
const REMOVAL_TRIGGER =
  /\b(?:without|do not like|do not want|do not eat|cannot eat|can not eat|not eat|nothing with|hold|skip|remove|minus|avoid|hate|dislike|no)\b/g;

const PRICE_PATTERNS: RegExp[] = [
  /\b(?:under|below|less than|cheaper than|max|maximum|up to|within|no more than|at most|not more than)\s*\$?\s*(\d+(?:\.\d{1,2})?)(?:\s*(?:dollars?|bucks?|usd))?/,
  /\$\s*(\d+(?:\.\d{1,2})?)\s*(?:or less|or under|or below|and under|max)/,
  /\b(\d+(?:\.\d{1,2})?)\s*(?:dollars?|bucks?)?\s*(?:or less|or under|or below|and under)/,
];
const CHEAP = /\b(?:cheap|cheapest|budget|inexpensive|affordable|low cost)\b/;
const POPULAR =
  /\b(?:most popular|most ordered|best seller|bestseller|popular|best|famous|top|favorite|favourite|recommended|recommend|signature)\b/;
const KIDS = /\b(?:kids?|child|children|toddlers?|picky|little ones?)\b/;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function blank(s: string, start: number, end: number): string {
  return s.slice(0, start) + " ".repeat(end - start) + s.slice(end);
}

function emptyIntent(raw: string, normalized: string): Intent {
  return {
    raw,
    normalized,
    exclude: [],
    excludeLabels: [],
    allergy: false,
    tags: [],
    maxPriceCents: null,
    cheap: false,
    categories: [],
    sort: null,
    kidFriendly: false,
    itemIds: [],
    faq: null,
    outOfScope: false,
    freeText: [],
    freeTextLabels: [],
    unmatched: [],
  };
}

/** Reads "pickles or onions under 10" -> ["pickles", "onions"]. */
function parseList(tail: string, vocab: Vocab): { items: string[]; endPos: number } {
  const toks = Array.from(tail.matchAll(/[a-z0-9$.]+|,/g)).map((m) => ({
    t: m[0],
    end: (m.index ?? 0) + m[0].length,
  }));
  const isSep = (t: string) => t === "," || SEPARATORS.has(t);
  const isStop = (t: string) => LIST_STOP.has(t) || /^[$\d]/.test(t);
  const items: string[] = [];
  let endPos = 0;
  let i = 0;
  while (i < toks.length) {
    const t = toks[i].t;
    if (isSep(t) || ARTICLES.has(t) || TRIGGER_WORDS.has(t)) {
      i++;
      continue;
    }
    if (isStop(t)) break;
    let len = 1;
    let phrase = t;
    const nx = toks[i + 1];
    if (nx && !isSep(nx.t) && !ARTICLES.has(nx.t) && !isStop(nx.t)) {
      const two = canonicalText(`${t} ${nx.t}`);
      if (vocab.foodPhrases.has(two)) {
        phrase = `${t} ${nx.t}`;
        len = 2;
      }
    }
    // A category word that is not also a food ("drink") ends the list.
    const canon = canonicalText(phrase);
    if (vocab.categoryWords.has(canon) && !vocab.foodPhrases.has(canon)) break;
    items.push(phrase);
    endPos = toks[i + len - 1].end;
    i += len;
    const after = toks[i];
    if (!after || !(isSep(after.t) || TRIGGER_WORDS.has(after.t))) break;
  }
  return { items, endPos };
}

function extractLists(
  work: string,
  trigger: RegExp,
  vocab: Vocab,
): { work: string; groups: string[][] } {
  const groups: string[][] = [];
  const re = new RegExp(trigger.source, "g");
  let w = work;
  let m: RegExpExecArray | null;
  while ((m = re.exec(w))) {
    const tailStart = m.index + m[0].length;
    const { items, endPos } = parseList(w.slice(tailStart), vocab);
    if (items.length === 0) continue;
    const absEnd = tailStart + endPos;
    w = blank(w, m.index, absEnd);
    groups.push(items);
    re.lastIndex = absEnd;
  }
  return { work: w, groups };
}

function addExclusion(intent: Intent, label: string) {
  const canon = canonicalText(label);
  if (!canon || STOPWORDS.has(canon) || ["it", "thing", "anything"].includes(canon)) return;
  if (!intent.exclude.includes(canon)) {
    intent.exclude.push(canon);
    intent.excludeLabels.push(label.trim());
  }
}

function matchFaq(normalized: string, faq: FaqEntry[]): string | null {
  const canon = canonicalText(normalized);
  const check = (topic: string, patterns: string[]): string | null => {
    for (const p of patterns) {
      const pc = canonicalText(normalizeInput(p));
      if (pc && containsPhrase(canon, pc)) return topic;
    }
    return null;
  };
  for (const e of faq) {
    const hit = check(e.topic, e.patterns);
    if (hit) return hit;
  }
  for (const b of BUILTIN_FAQ) {
    const hit = check(b.topic, b.patterns);
    if (hit) return hit;
  }
  return null;
}

export function parse(q: string, vocab: Vocab): Intent {
  const normalized = normalizeInput(q);
  const intent = emptyIntent(q.slice(0, 200), normalized);
  let work = ` ${normalized} `;

  // 1. Price
  for (const re of PRICE_PATTERNS) {
    const m = re.exec(work);
    if (m) {
      intent.maxPriceCents = Math.round(parseFloat(m[1]) * 100);
      work = blank(work, m.index, m.index + m[0].length);
      break;
    }
  }
  const cheap = CHEAP.exec(work);
  if (cheap) {
    intent.cheap = true;
    work = blank(work, cheap.index, cheap.index + cheap[0].length);
  }

  // 2. Allergies: "allergic to peanuts", "peanut allergy", "nut free"
  {
    const r = extractLists(work, ALLERGY_TRIGGER, vocab);
    work = r.work;
    for (const g of r.groups) {
      intent.allergy = true;
      g.forEach((x) => addExclusion(intent, x));
    }
  }
  {
    const re = /\b([a-z]+) allergy\b/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(work))) {
      if (ARTICLES.has(m[1]) || LIST_STOP.has(m[1]) || m[1] === "food") continue;
      intent.allergy = true;
      addExclusion(intent, m[1]);
      work = blank(work, m.index, m.index + m[0].length);
    }
  }
  {
    // "gluten intolerant", "lactose intolerance", "celiac": same as "gluten free".
    // Only known allergen words, so "I am intolerant to ..." is left alone.
    const known = Object.keys(ALLERGEN_EXPANSIONS).map(escapeRe).join("|");
    work = work
      .replace(new RegExp(`\\b(${known}) (?:intolerant|intolerance|sensitive|sensitivity)\\b`, "g"), "$1 free")
      .replace(/\b(?:celiac|coeliac)(?: disease)?\b/g, "gluten free");
  }
  {
    // "gluten free": a tag if the menu uses that tag, otherwise an exclusion.
    const re = /\b([a-z]+) free\b/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(work))) {
      const x = m[1];
      if (ARTICLES.has(x) || LIST_STOP.has(x) || STOPWORDS.has(x)) continue;
      const tag = `${x} free`;
      const known = Object.prototype.hasOwnProperty.call(ALLERGEN_EXPANSIONS, canonicalText(x));
      if (vocab.dietaryTags.includes(tag)) {
        if (!intent.tags.includes(tag)) intent.tags.push(tag);
      } else {
        addExclusion(intent, x);
      }
      if (known) intent.allergy = true;
      work = blank(work, m.index, m.index + m[0].length);
    }
  }

  // 3. Removals: "no pickles or onions", "without onions", "hate mushrooms"
  {
    const r = extractLists(work, REMOVAL_TRIGGER, vocab);
    work = r.work;
    for (const g of r.groups) g.forEach((x) => addExclusion(intent, x));
  }

  // 4. Dietary tags (the tenant's own tags plus common aliases)
  {
    const aliases = new Map<string, string>(Object.entries(DIETARY_ALIASES));
    for (const tag of vocab.dietaryTags) if (!aliases.has(tag)) aliases.set(tag, tag);
    const keys = Array.from(aliases.keys()).sort((a, b) => b.length - a.length);
    for (const alias of keys) {
      const m = new RegExp(`\\b${escapeRe(alias)}\\b`).exec(work);
      if (!m) continue;
      const tag = aliases.get(alias) as string;
      if (!intent.tags.includes(tag)) intent.tags.push(tag);
      work = blank(work, m.index, m.index + m[0].length);
    }
  }

  // 5. Sort and audience
  const pop = POPULAR.exec(work);
  if (pop) {
    intent.sort = "popular";
    work = blank(work, pop.index, pop.index + pop[0].length);
  }
  const kids = KIDS.exec(work);
  if (kids) {
    intent.kidFriendly = true;
    work = blank(work, kids.index, kids.index + kids[0].length);
  }

  // 6. A specific item by name or keyword (fuzzy: up to 2 edits on long names)
  {
    const toks = Array.from(work.matchAll(/[a-z0-9]+/g)).map((m) => ({
      t: m[0],
      start: m.index ?? 0,
      end: (m.index ?? 0) + m[0].length,
    }));
    const hit = new Set<string>();
    for (let n = Math.min(4, toks.length); n >= 1; n--) {
      for (let s = 0; s + n <= toks.length; s++) {
        const slice = toks.slice(s, s + n);
        if (slice.some((x) => work.slice(x.start, x.end).trim() === "")) continue;
        if (STOPWORDS.has(slice[0].t) || STOPWORDS.has(slice[n - 1].t)) continue;
        const phrase = slice.map((x) => x.t).join(" ");
        const canon = canonicalText(phrase);
        if (canon.length < 3) continue;
        // Compare the canonical form and the raw spelling: the singularizer
        // would turn the typo "smahs" into "smah" and lose the match.
        const forms = Array.from(new Set([canon, phrase]));
        let matched = false;
        for (const item of vocab.items) {
          for (const name of item.names) {
            const ok = forms.some((f) => {
              if (f === name) return true;
              const maxDist = f.length >= 9 ? 2 : f.length >= 5 ? 1 : 0;
              return maxDist > 0 && levenshtein(f, name, maxDist) <= maxDist;
            });
            if (ok) {
              hit.add(item.id);
              matched = true;
            }
          }
        }
        if (matched) work = blank(work, slice[0].start, slice[n - 1].end);
      }
    }
    intent.itemIds = Array.from(hit);
  }

  // 7. Categories ("burgers", "drinks", "sando" -> sandwich)
  if (intent.itemIds.length === 0) {
    const wordMatches = Array.from(work.matchAll(/[a-z0-9]+/g));
    const queryCanon = new Set(wordMatches.map((m) => canonicalText(m[0])));
    let best = 0;
    let winners: string[] = [];
    const used = new Set<string>();
    for (const cat of vocab.categories) {
      const words = canonicalText(cat)
        .split(" ")
        .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
      const hits = words.filter((w) => queryCanon.has(w));
      if (hits.length === 0) continue;
      if (hits.length > best) {
        best = hits.length;
        winners = [cat];
        used.clear();
        hits.forEach((h) => used.add(h));
      } else if (hits.length === best) {
        winners.push(cat);
        hits.forEach((h) => used.add(h));
      }
    }
    intent.categories = winners;
    for (const m of wordMatches) {
      if (used.has(canonicalText(m[0]))) {
        work = blank(work, m.index ?? 0, (m.index ?? 0) + m[0].length);
      }
    }
  }

  const structured =
    intent.exclude.length > 0 ||
    intent.tags.length > 0 ||
    intent.maxPriceCents !== null ||
    intent.cheap ||
    intent.categories.length > 0 ||
    intent.sort !== null ||
    intent.kidFriendly ||
    intent.itemIds.length > 0;

  // 8. FAQ topics (only when nothing about food was asked)
  if (!structured) intent.faq = matchFaq(normalized, vocab.faq);

  // 9. Whatever is left: words on this menu become a text search
  for (const w of tokenize(work)) {
    if (w.length < 3 || /^\d+$/.test(w) || STOPWORDS.has(w)) continue;
    const c = canonicalText(w);
    if (!c || STOPWORDS.has(c)) continue;
    if (vocab.knownWords.has(c)) {
      if (!intent.freeText.includes(c)) {
        intent.freeText.push(c);
        intent.freeTextLabels.push(w);
      }
    } else if (!intent.unmatched.includes(w)) {
      intent.unmatched.push(w);
    }
  }

  intent.outOfScope = !structured && !intent.faq && intent.freeText.length === 0;
  return intent;
}
