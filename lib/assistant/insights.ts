/**
 * What customers asked the menu assistant, for the owner's dashboard.
 * `summarizeQueries` is pure so it can be tested; `getAssistantInsights`
 * lives in data.ts next to the other tenant-scoped reads.
 */

export type InsightRow = {
  q: string;
  resultCount: number;
  addedItemId: string | null;
  source: string;
  intent: unknown;
};

export type CountedQuestion = { q: string; count: number };

export type AssistantInsights = {
  days: number;
  total: number;
  /** Questions that looked like a menu search but found nothing. */
  unansweredCount: number;
  /** Questions where the customer tapped a result. */
  clickedCount: number;
  /** clickedCount / questions that showed results; null with no such questions. */
  clickRate: number | null;
  bySource: { TEXT: number; VOICE: number; CHIP: number };
  topQuestions: CountedQuestion[];
  unanswered: CountedQuestion[];
};

const TOP_N = 8;

/** Groups "No onions?", "no onions" and " No  onions " together. */
export function questionKey(q: string): string {
  return q
    .toLowerCase()
    .trim()
    .replace(/[?!.,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isFaqAnswer(intent: unknown): boolean {
  return typeof intent === "object" && intent !== null && Boolean((intent as { faq?: unknown }).faq);
}

function tally(keys: string[]): CountedQuestion[] {
  const counts = new Map<string, number>();
  for (const k of keys) if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  return [...counts.entries()]
    .map(([q, count]) => ({ q, count }))
    .sort((a, b) => b.count - a.count || a.q.localeCompare(b.q))
    .slice(0, TOP_N);
}

export function summarizeQueries(rows: InsightRow[], days: number): AssistantInsights {
  const bySource = { TEXT: 0, VOICE: 0, CHIP: 0 };
  const unansweredKeys: string[] = [];
  let unansweredCount = 0;
  let clickedCount = 0;
  let withResults = 0;

  for (const r of rows) {
    if (r.source === "TEXT" || r.source === "VOICE" || r.source === "CHIP") bySource[r.source]++;
    if (r.resultCount > 0) {
      withResults++;
      if (r.addedItemId) clickedCount++;
    } else if (!isFaqAnswer(r.intent)) {
      // An FAQ answer legitimately has no menu results; it is not a miss.
      unansweredCount++;
      unansweredKeys.push(questionKey(r.q));
    }
  }

  return {
    days,
    total: rows.length,
    unansweredCount,
    clickedCount,
    clickRate: withResults > 0 ? clickedCount / withResults : null,
    bySource,
    topQuestions: tally(rows.map((r) => questionKey(r.q))),
    unanswered: tally(unansweredKeys),
  };
}
