import { describe, expect, it } from "vitest";
import { themeCssBlock } from "@/lib/color";
import { passesAA } from "@/lib/contrast";

function varOf(css: string, name: string): string {
  const m = css.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!m) throw new Error(`--${name} missing from theme block`);
  return m[1].trim();
}

describe("themeCssBlock --accent-text", () => {
  it("is emitted for the default theme and passes AA on white", () => {
    const css = themeCssBlock({});
    expect(varOf(css, "accent-text")).toMatch(/^#[0-9a-f]{6}$/i);
    expect(passesAA(varOf(css, "accent-text"), "#ffffff")).toBe(true);
  });

  it.each(["#C0673E", "#fbbf24", "#f4a261", "#9b1c31", "#0ea5e9"])(
    "stays readable on white for accent %s",
    (accent) => {
      const css = themeCssBlock({ accentColor: accent });
      expect(passesAA(varOf(css, "accent-text"), "#ffffff")).toBe(true);
    },
  );

  it("leaves --accent itself untouched (used for fills)", () => {
    const css = themeCssBlock({ accentColor: "#fbbf24" });
    expect(varOf(css, "accent")).toBe("#fbbf24");
  });

  it("keeps the vars MenuItemCard relies on", () => {
    const css = themeCssBlock({});
    for (const v of ["brand-hex", "brand-rgb", "brand-on-white", "accent", "accent-text", "body-text", "body-text-rgb", "font-display"]) {
      expect(() => varOf(css, v)).not.toThrow();
    }
  });
});
