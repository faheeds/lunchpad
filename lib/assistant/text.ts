/** Text helpers shared by the parser and ranker. Pure, no dependencies. */

export const MAX_QUESTION_LENGTH = 200;

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
};

const CONTRACTIONS: [RegExp, string][] = [
  [/\bwon't\b/g, "will not"],
  [/\bcan't\b/g, "cannot"],
  [/\bdon't\b/g, "do not"],
  [/\bdoesn't\b/g, "does not"],
  [/\bdidn't\b/g, "did not"],
  [/\bisn't\b/g, "is not"],
  [/\bi'm\b/g, "i am"],
  [/\bi'd\b/g, "i would"],
  [/\bi'll\b/g, "i will"],
  [/\bi've\b/g, "i have"],
  [/\bit's\b/g, "it is"],
  [/\bwhat's\b/g, "what is"],
  [/\bthat's\b/g, "that is"],
  [/n't\b/g, " not"],
  // typed or dictated without the apostrophe
  [/\bdont\b/g, "do not"],
  [/\bdoesnt\b/g, "does not"],
  [/\bcant\b/g, "cannot"],
  [/\bwont\b/g, "will not"],
];

// Politeness and filler that carries no meaning for the search.
const FILLER = [
  "can i get", "can i have", "could i get", "could i have", "may i have",
  "i want", "i would like", "i need", "show me", "do you have",
  "do you guys have", "do you serve", "looking for", "give me", "get me",
  "please", "thanks", "thank you", "something", "anything", "for me", "my",
];
const FILLER_RE = new RegExp(`\\b(?:${FILLER.join("|")})\\b`, "g");

export function stripDiacritics(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/**
 * Lowercase, expand contractions, turn number words into digits and strip
 * filler. Keeps `$`, digits and commas, which the parser needs.
 */
export function normalizeInput(q: string): string {
  let s = stripDiacritics(q.slice(0, MAX_QUESTION_LENGTH).toLowerCase());
  s = s.replace(/[‘’`]/g, "'");
  for (const [re, to] of CONTRACTIONS) s = s.replace(re, to);
  s = s.replace(/\bw\/o\b/g, "without").replace(/\bw\/\b/g, "with");
  s = s.replace(/&/g, " and ");
  s = s.replace(
    /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty)\b/g,
    (m) => String(NUMBER_WORDS[m]),
  );
  s = s.replace(/'s\b/g, "").replace(/'/g, "");
  s = s.replace(/[^a-z0-9$.,\- ]/g, " ");
  // "gluten-free" -> "gluten free"
  s = s.replace(/([a-z])-(?=[a-z])/g, "$1 ");
  // drop periods that are not decimal points
  s = s.replace(/(?<!\d)\.|\.(?!\d)/g, " ");
  s = s.replace(FILLER_RE, " ");
  return s.replace(/\s+/g, " ").trim();
}

/** Lowercase alphanumeric words. */
export function tokenize(s: string): string[] {
  return stripDiacritics(s.toLowerCase()).split(/[^a-z0-9]+/).filter(Boolean);
}

/** Very small English singularizer; applied to both sides of every match. */
export function singularize(w: string): string {
  if (w.length <= 3) return w;
  if (/(ss|us|is)$/.test(w)) return w;
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (/(ches|shes|xes|zes|sses)$/.test(w)) return w.slice(0, -2);
  if (/oes$/.test(w)) return w.slice(0, -2);
  if (w.endsWith("s")) return w.slice(0, -1);
  return w;
}

/**
 * Edit distance where an adjacent swap counts as one edit ("smahs" is one
 * edit from "smash"). Gives up and returns max + 1 once it exceeds `max`.
 */
export function levenshtein(a: string, b: string, max = 2): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, prev2[j - 2] + 1);
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length] <= max ? prev[b.length] : max + 1;
}

export function normalizeTag(tag: string): string {
  return stripDiacritics(tag.toLowerCase()).replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
}

export function titleCase(s: string): string {
  return s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export function formatDollars(cents: number): string {
  const d = cents / 100;
  return Number.isInteger(d) ? `$${d}` : `$${d.toFixed(2)}`;
}
