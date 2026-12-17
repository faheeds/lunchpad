import { describe, expect, it } from "vitest";
import { buildOrderHref, parseRemoveParam } from "@/lib/assistant/order-link";

describe("buildOrderHref", () => {
  it("links to the item with no removals", () => {
    expect(buildOrderHref({ slug: "smash-burger", appliedRemovals: [] })).toBe("/order?item=smash-burger");
  });

  it("carries removals by name, pipe separated and URL encoded", () => {
    const href = buildOrderHref({ slug: "smash-burger", appliedRemovals: ["Pickles", "Red Onions"] });
    expect(href).toBe("/order?item=smash-burger&remove=Pickles%7CRed+Onions");
    const url = new URL(href, "https://x.test");
    expect(parseRemoveParam(url.searchParams.get("remove"))).toEqual(["Pickles", "Red Onions"]);
  });

  it("round-trips a name containing a comma", () => {
    const href = buildOrderHref({ slug: "x", appliedRemovals: ["Lettuce, tomato"] });
    const url = new URL(href, "https://x.test");
    expect(parseRemoveParam(url.searchParams.get("remove"))).toEqual(["Lettuce, tomato"]);
  });
});

describe("parseRemoveParam", () => {
  it("handles missing and odd input without throwing", () => {
    expect(parseRemoveParam(undefined)).toEqual([]);
    expect(parseRemoveParam(null)).toEqual([]);
    expect(parseRemoveParam("")).toEqual([]);
    expect(parseRemoveParam("||  |")).toEqual([]);
  });

  it("takes the first value of a repeated param and trims", () => {
    expect(parseRemoveParam([" Pickles | Onions ", "Ignored"])).toEqual(["Pickles", "Onions"]);
  });

  it("drops duplicates (case-insensitive) and caps the count and length", () => {
    expect(parseRemoveParam("Pickles|pickles|PICKLES")).toEqual(["Pickles"]);
    const many = Array.from({ length: 50 }, (_, i) => `Item${i}`).join("|");
    expect(parseRemoveParam(many)).toHaveLength(20);
    expect(parseRemoveParam("x".repeat(500))[0]).toHaveLength(60);
  });
});
