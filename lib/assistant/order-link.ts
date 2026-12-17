import type { AssistantResultItem } from "./types";

const REMOVE_SEPARATOR = "|";
const MAX_REMOVALS = 20;
const MAX_NAME_LENGTH = 60;

/**
 * Link from an assistant result to the order page. Removals travel by display
 * name because the order form tracks them by name, and are separated with "|"
 * so a name can safely contain a comma.
 */
export function buildOrderHref(
  item: Pick<AssistantResultItem, "slug" | "appliedRemovals">,
): string {
  const params = new URLSearchParams({ item: item.slug });
  const removals = item.appliedRemovals.filter(Boolean).slice(0, MAX_REMOVALS);
  if (removals.length > 0) params.set("remove", removals.join(REMOVE_SEPARATOR));
  return `/order?${params.toString()}`;
}

/** Parse the `remove=` query value back into names. Never throws. */
export function parseRemoveParam(value: string | string[] | undefined | null): string[] {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || typeof raw !== "string") return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(REMOVE_SEPARATOR)) {
    const name = part.trim().slice(0, MAX_NAME_LENGTH);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= MAX_REMOVALS) break;
  }
  return out;
}
