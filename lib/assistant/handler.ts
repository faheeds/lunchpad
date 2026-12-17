/**
 * The request logic behind POST /api/assistant, with its dependencies
 * passed in so it can be tested without a database or Next.js. The route
 * file only wires real dependencies into this.
 */
import { z } from "zod";
import { answerQuestion, MAX_RESULTS } from "./index";
import type {
  AssistantItem,
  AssistantNotice,
  AssistantResultItem,
  AssistantSource,
  FaqEntry,
  Intent,
  Vocab,
} from "./types";
import type { RateLimiter } from "./rate-limit";
import { MAX_QUESTION_LENGTH } from "./text";

export type TenantData = {
  items: AssistantItem[];
  vocab: Vocab;
  faq: FaqEntry[];
  popularity: Record<string, number>;
};

export type AssistantTenant = {
  id: string;
  name: string;
  contactPhone: string | null;
  contactEmail: string | null;
  deliveryEnabled: boolean;
  allergenNotice?: string | null;
  /** undefined (older raw-SQL fallback rows) counts as enabled. */
  assistantEnabled?: boolean;
  assistantFaq?: unknown;
};

export type AssistantLogRow = {
  restaurantId: string;
  q: string;
  intent: Intent;
  resultCount: number;
  matchedItemIds: string[];
  source: AssistantSource;
};

export type AssistantDeps = {
  /** MUST return only the given restaurant's data. */
  loadData: (restaurant: AssistantTenant) => Promise<TenantData>;
  /** Returns the new row's id, or null when logging failed. */
  logQuery: (row: AssistantLogRow) => Promise<string | null>;
  limiter: RateLimiter;
};

export type AssistantHttpResult = {
  status: number;
  headers?: Record<string, string>;
  json: unknown;
};

const bodySchema = z.object({
  q: z.string().trim().min(1).max(MAX_QUESTION_LENGTH),
  source: z.enum(["TEXT", "VOICE", "CHIP"]).default("TEXT"),
  chip: z.string().max(60).nullish(),
  /** "Show more": how many results to return (default 10, at most 50). */
  limit: z.number().int().min(1).max(50).optional(),
});

export type AssistantApiResponse = {
  queryId: string | null;
  answer: string;
  results: AssistantResultItem[];
  notices: AssistantNotice[];
  chips: string[];
  /** Total matches, which can exceed results.length. */
  total: number;
};

export async function handleAssistant(args: {
  body: unknown;
  ip: string;
  /** From getCurrentRestaurant(): never from the request body. */
  restaurant: AssistantTenant | null;
  deps: AssistantDeps;
}): Promise<AssistantHttpResult> {
  const { body, ip, restaurant, deps } = args;

  if (!restaurant || restaurant.assistantEnabled === false) {
    return { status: 404, json: { error: "Not found." } };
  }

  const gate = deps.limiter.check(ip);
  if (!gate.ok) {
    return {
      status: 429,
      headers: { "Retry-After": String(Math.max(1, Math.ceil(gate.retryAfterMs / 1000))) },
      json: { error: "Too many questions. Please wait a moment." },
    };
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return { status: 400, json: { error: "Please type a question (up to 200 characters)." } };
  }
  const { q, source, limit } = parsed.data;

  const data = await deps.loadData(restaurant);
  const response = answerQuestion({
    q,
    items: data.items,
    vocab: data.vocab,
    faq: data.faq,
    popularity: data.popularity,
    limit,
    restaurant: {
      name: restaurant.name,
      contactPhone: restaurant.contactPhone,
      contactEmail: restaurant.contactEmail,
      deliveryEnabled: restaurant.deliveryEnabled,
      allergenNotice: restaurant.allergenNotice ?? null,
    },
  });

  // "Show more" repeats a question already logged, so it is not logged again.
  let queryId: string | null = null;
  if (limit === undefined || limit <= MAX_RESULTS) try {
    queryId = await deps.logQuery({
      restaurantId: restaurant.id,
      q,
      intent: response.intent,
      resultCount: response.results.length,
      matchedItemIds: response.results.map((r) => r.itemId),
      source,
    });
  } catch {
    // Logging must never break an answer.
  }

  const out: AssistantApiResponse = {
    queryId,
    answer: response.answer,
    results: response.results,
    notices: response.notices,
    chips: response.chips,
    total: response.total,
  };
  return { status: 200, json: out };
}
