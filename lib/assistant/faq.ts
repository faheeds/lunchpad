import type { FaqEntry } from "./types";

/** What the owner edits: a few ways customers might ask, and one answer. */
export type FaqDraft = { questions: string[]; answer: string };

export function draftsToFaq(drafts: FaqDraft[]): FaqEntry[] {
  return drafts
    .map((d) => {
      const patterns = [...new Set(d.questions.map((q) => q.trim()).filter(Boolean))];
      return { topic: patterns[0] ?? "", patterns, answer: d.answer.trim() };
    })
    .filter((e) => e.topic && e.answer);
}

export function faqToDrafts(faq: FaqEntry[]): FaqDraft[] {
  return faq.map((e) => ({
    questions: e.patterns.length > 0 ? e.patterns : [e.topic],
    answer: e.answer,
  }));
}

/** "parking, where do I park" -> ["parking", "where do I park"] */
export function splitQuestions(text: string): string[] {
  return text
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}
