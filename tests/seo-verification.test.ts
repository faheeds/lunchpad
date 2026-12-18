import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => ({ get: () => null }) }));

import { platformVerification } from "@/lib/seo";

const KEYS = ["GOOGLE_SITE_VERIFICATION", "BING_SITE_VERIFICATION"] as const;
let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) delete process.env[k];
});

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("platformVerification", () => {
  it("returns {} when both env vars are unset", () => {
    expect(platformVerification()).toEqual({});
  });

  it("returns {} when env vars are empty or whitespace-only", () => {
    process.env.GOOGLE_SITE_VERIFICATION = "   ";
    process.env.BING_SITE_VERIFICATION = "\n\t ";
    expect(platformVerification()).toEqual({});
    process.env.GOOGLE_SITE_VERIFICATION = "";
    process.env.BING_SITE_VERIFICATION = "";
    expect(platformVerification()).toEqual({});
  });

  it("returns trimmed google and msvalidate.01 when both are set", () => {
    process.env.GOOGLE_SITE_VERIFICATION = "  g-token-123 ";
    process.env.BING_SITE_VERIFICATION = "\tB1NG\n";
    expect(platformVerification()).toEqual({ google: "g-token-123", other: { "msvalidate.01": "B1NG" } });
  });

  it("google only: no `other` key", () => {
    process.env.GOOGLE_SITE_VERIFICATION = "g";
    const v = platformVerification();
    expect(v).toEqual({ google: "g" });
    expect("other" in v).toBe(false);
  });

  it("bing only: no `google` key", () => {
    process.env.BING_SITE_VERIFICATION = "b";
    const v = platformVerification();
    expect(v).toEqual({ other: { "msvalidate.01": "b" } });
    expect("google" in v).toBe(false);
  });

  it("reads env at call time (not cached at import)", () => {
    expect(platformVerification()).toEqual({});
    process.env.GOOGLE_SITE_VERIFICATION = "later";
    expect(platformVerification()).toEqual({ google: "later" });
  });
});
