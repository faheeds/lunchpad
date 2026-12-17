import type { AssistantItem, AssistantResponse, FaqEntry, RestaurantInfo, Vocab } from "./types";
import { parse } from "./parse";
import { rank } from "./rank";
import { respond } from "./respond";
import { buildVocab } from "./vocab";

export { buildVocab } from "./vocab";
export { parse } from "./parse";
export { rank } from "./rank";
export { respond, MAX_RESULTS, DEFAULT_ALLERGEN_NOTICE } from "./respond";
export type {
  AssistantItem,
  AssistantNotice,
  AssistantResponse,
  AssistantResultItem,
  AssistantSource,
  FaqEntry,
  Intent,
  MatchKind,
  RemovalOption,
  RestaurantInfo,
  Vocab,
} from "./types";

/**
 * Answers one question from already-loaded tenant data. Pure and
 * synchronous; the API route does the loading, caching and logging.
 */
export function answerQuestion(args: {
  q: string;
  items: AssistantItem[];
  vocab?: Vocab;
  faq?: FaqEntry[];
  popularity?: Record<string, number>;
  restaurant: RestaurantInfo;
  limit?: number;
}): AssistantResponse {
  const faq = args.faq ?? [];
  const vocab = args.vocab ?? buildVocab(args.items, faq);
  const intent = parse(args.q, vocab);
  const outcome = rank(args.items, intent, args.popularity ?? {});
  return respond({ intent, outcome, items: args.items, faq, restaurant: args.restaurant, limit: args.limit });
}
