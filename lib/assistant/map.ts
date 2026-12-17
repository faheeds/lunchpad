/**
 * Pure helpers that turn database rows into the engine's shapes. Kept free
 * of Prisma imports so they are cheap to unit test.
 */
import { z } from "zod";
import type { AssistantItem, FaqEntry } from "./types";

export type MenuRow = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  basePriceCents: number;
  category: string | null;
  dietaryTags: string[];
  keywords: string[];
  ingredients: string[];
  kidFriendly: boolean;
  requiredChoices: string[];
  sortOrder: number;
  options: { id: string; name: string }[];
  sizes: { priceCents: number }[];
};

/** Descriptions are stored as "Category Name. Actual text." (see MenuItemCard). */
export function stripCategoryPrefix(description: string | null): string | null {
  if (!description) return null;
  const match = description.match(/^[^.]+\.\s*([\s\S]*)/);
  return match ? match[1].trim() || null : description;
}

/** Pure mapping from a database row to the engine's item shape. */
export function toAssistantItem(row: MenuRow): AssistantItem {
  const sizePrices = row.sizes.map((s) => s.priceCents);
  const multiSize = sizePrices.length > 1;
  const price = sizePrices.length > 0 ? Math.min(...sizePrices) : row.basePriceCents;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: stripCategoryPrefix(row.description),
    imageUrl: row.imageUrl,
    category: row.category,
    priceCents: price,
    fromPrice: multiSize,
    needsChoice: multiSize || row.requiredChoices.length > 0,
    dietaryTags: row.dietaryTags,
    keywords: row.keywords,
    ingredients: row.ingredients,
    kidFriendly: row.kidFriendly,
    removals: row.options.map((o) => ({ id: o.id, name: o.name })),
    sortOrder: row.sortOrder,
  };
}

const faqSchema = z.array(
  z.object({
    topic: z.string().min(1),
    patterns: z.array(z.string()).default([]),
    answer: z.string().min(1),
  }),
);

export function parseFaq(raw: unknown): FaqEntry[] {
  const r = faqSchema.safeParse(raw ?? []);
  return r.success ? r.data : [];
}
