/**
 * Loads one tenant's menu for the assistant. Every query here is scoped to
 * the restaurantId passed in (see lib/MULTI_TENANT_RULES.md). Results are
 * cached per tenant in memory: the menu for 60 seconds, popularity for an
 * hour, so a burst of questions costs one database read.
 */
import { OrderStatus, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { buildVocab } from "./vocab";
import { parseFaq, toAssistantItem } from "./map";
import type { AssistantItem } from "./types";
import { summarizeQueries, type AssistantInsights } from "./insights";
import type { AssistantLogRow, AssistantTenant, TenantData } from "./handler";

const MENU_TTL_MS = 60_000;
const POPULARITY_TTL_MS = 60 * 60_000;
const POPULARITY_DAYS = 60;

type MenuCacheEntry = { at: number; items: AssistantItem[]; faqKey: string; data: TenantData };
const menuCache = new Map<string, MenuCacheEntry>();
const popularityCache = new Map<string, { at: number; value: Record<string, number> }>();

async function loadPopularity(restaurantId: string): Promise<Record<string, number>> {
  const hit = popularityCache.get(restaurantId);
  if (hit && Date.now() - hit.at < POPULARITY_TTL_MS) return hit.value;
  const since = new Date(Date.now() - POPULARITY_DAYS * 24 * 60 * 60 * 1000);
  const grouped = await prisma.orderItem.groupBy({
    by: ["menuItemId"],
    where: {
      order: {
        restaurantId,
        createdAt: { gte: since },
        status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] },
      },
    },
    _count: { _all: true },
  });
  const value: Record<string, number> = {};
  for (const g of grouped) value[g.menuItemId] = g._count._all;
  popularityCache.set(restaurantId, { at: Date.now(), value });
  return value;
}

export async function loadTenantData(restaurant: AssistantTenant): Promise<TenantData> {
  const faq = parseFaq(restaurant.assistantFaq);
  const faqKey = JSON.stringify(faq);
  const cached = menuCache.get(restaurant.id);
  if (cached && Date.now() - cached.at < MENU_TTL_MS) {
    if (cached.faqKey === faqKey) return cached.data;
    const data = { ...cached.data, faq, vocab: buildVocab(cached.items, faq) };
    menuCache.set(restaurant.id, { ...cached, faqKey, data });
    return data;
  }

  const rows = await prisma.menuItem.findMany({
    where: { restaurantId: restaurant.id, isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: {
      id: true,
      slug: true,
      name: true,
      description: true,
      imageUrl: true,
      basePriceCents: true,
      category: true,
      dietaryTags: true,
      keywords: true,
      ingredients: true,
      kidFriendly: true,
      requiredChoices: true,
      sortOrder: true,
      options: {
        where: { optionType: "REMOVAL" },
        orderBy: { sortOrder: "asc" },
        select: { id: true, name: true },
      },
      sizes: { select: { priceCents: true } },
    },
  });
  const items = rows.map(toAssistantItem);
  const popularity = await loadPopularity(restaurant.id).catch(() => ({}));
  const data: TenantData = { items, faq, vocab: buildVocab(items, faq), popularity };
  menuCache.set(restaurant.id, { at: Date.now(), items, faqKey, data });
  return data;
}

/** Writes one AssistantQuery row. Stores no customer id, name or IP. */
export async function logAssistantQuery(row: AssistantLogRow): Promise<string | null> {
  const created = await prisma.assistantQuery.create({
    data: {
      restaurantId: row.restaurantId,
      q: row.q,
      intent: row.intent as unknown as Prisma.InputJsonValue,
      resultCount: row.resultCount,
      matchedItemIds: row.matchedItemIds,
      source: row.source,
    },
    select: { id: true },
  });
  return created.id;
}

/**
 * Remembers which result was tapped. Only touches a query that belongs to
 * this tenant, that listed this item, and that has no tap recorded yet.
 */
export async function recordAssistantClick(restaurantId: string, queryId: string, itemId: string): Promise<boolean> {
  const res = await prisma.assistantQuery.updateMany({
    where: { id: queryId, restaurantId, addedItemId: null, matchedItemIds: { has: itemId } },
    data: { addedItemId: itemId },
  });
  return res.count > 0;
}

const MAX_ROWS = 5000;

/** Owner dashboard numbers. Scoped to one restaurant. */
export async function getAssistantInsights(restaurantId: string, days = 30): Promise<AssistantInsights> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const rows = await prisma.assistantQuery.findMany({
    where: { restaurantId, createdAt: { gte: since } },
    select: { q: true, resultCount: true, addedItemId: true, source: true, intent: true },
    orderBy: { createdAt: "desc" },
    take: MAX_ROWS,
  });
  return summarizeQueries(rows, days);
}
