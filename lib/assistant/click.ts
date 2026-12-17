/**
 * Request logic behind POST /api/assistant/click: records which result a
 * customer tapped. Dependencies are injected so it can be tested without a
 * database. The tenant comes from the host, never the body.
 */
import { z } from "zod";
import type { RateLimiter } from "./rate-limit";

const bodySchema = z.object({
  queryId: z.string().min(1).max(60),
  itemId: z.string().min(1).max(60),
});

export type ClickDeps = {
  /** Sets the tapped item on that tenant's query. Resolves true if a row changed. */
  recordClick: (restaurantId: string, queryId: string, itemId: string) => Promise<boolean>;
  limiter: RateLimiter;
};

export async function handleClick(args: {
  body: unknown;
  ip: string;
  restaurant: { id: string; assistantEnabled?: boolean } | null;
  deps: ClickDeps;
}): Promise<{ status: number; json: { ok: boolean } }> {
  const { body, ip, restaurant, deps } = args;
  if (!restaurant || restaurant.assistantEnabled === false) return { status: 404, json: { ok: false } };
  if (!deps.limiter.check(ip).ok) return { status: 429, json: { ok: false } };
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return { status: 400, json: { ok: false } };
  try {
    const changed = await deps.recordClick(restaurant.id, parsed.data.queryId, parsed.data.itemId);
    return { status: 200, json: { ok: changed } };
  } catch {
    return { status: 200, json: { ok: false } };
  }
}
