import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";

/**
 * setStripeTax server action (app/admin/(protected)/settings/page.tsx, PR #392).
 *
 * The action is a non-exported inline "use server" function, so we render the
 * page (a server component returning a React element tree, with child
 * components stubbed) and pull the action off the <form action={...}> in the
 * Payments tab. Everything external is mocked: prisma, auth, Stripe, Next.
 *
 * Rules under test:
 *  - enabling requires a connected + onboarded account AND Stripe Tax settings
 *    status "active" on THAT connected account;
 *  - disabling is always allowed (no Stripe call);
 *  - only requireRestaurant()'s restaurant is ever updated (cross-tenant);
 *  - OWNER role is required.
 */

class Redirect extends Error {
  constructor(public url: string) {
    super(`NEXT_REDIRECT ${url}`);
  }
}

const m = vi.hoisted(() => ({
  requireRestaurant: vi.fn(),
  requireAdminRole: vi.fn(),
  auth: vi.fn(),
  taxSettingsRetrieve: vi.fn(),
  restaurantUpdate: vi.fn(),
  revalidatePath: vi.fn(),
  stripeConfigured: true,
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: m.revalidatePath }));
vi.mock("next/link", () => ({ default: (p: any) => React.createElement("a", p) }));
vi.mock("@/lib/restaurant", () => ({ requireRestaurant: m.requireRestaurant }));
vi.mock("@/lib/admin-auth", () => ({ requireAdminRole: m.requireAdminRole }));
vi.mock("@/lib/auth", () => ({ auth: m.auth }));
vi.mock("@/lib/db", () => ({
  prisma: {
    restaurant: { update: m.restaurantUpdate },
    adminUser: { findFirst: vi.fn().mockResolvedValue(null) },
    school: { count: vi.fn().mockResolvedValue(0) },
    menuItem: { count: vi.fn().mockResolvedValue(0) },
  },
}));
vi.mock("@/lib/payments/stripe", () => ({
  get stripe() {
    return m.stripeConfigured ? { tax: { settings: { retrieve: m.taxSettingsRetrieve } } } : null;
  },
}));
const stub = (name: string) => () => React.createElement("div", { "data-stub": name });
vi.mock("@/components/admin/theme-picker", () => ({ ThemePicker: stub("ThemePicker") }));
vi.mock("@/components/admin/copy-url-button", () => ({ CopyUrlButton: stub("CopyUrlButton") }));
vi.mock("@/components/admin/image-upload", () => ({ ImageUpload: stub("ImageUpload") }));
vi.mock("@/components/admin/settings-tabs", () => ({ SettingsTabs: stub("SettingsTabs") }));
vi.mock("@/components/admin/live-branding-preview", () => ({ LiveBrandingPreview: stub("LiveBrandingPreview") }));
vi.mock("@/components/admin/confirm-button", () => ({ ConfirmButton: stub("ConfirmButton") }));

(globalThis as any).React = React;

const { default: AdminSettingsPage } = await import("@/app/admin/(protected)/settings/page");

const RESTAURANT = {
  id: "rest-A",
  slug: "a",
  name: "A Kitchen",
  stripeAccountId: "acct_A",
  stripeOnboardingComplete: true,
  stripeTaxEnabled: false,
  landingContent: null,
};

/** Depth-first search of a React element tree for <form> elements. */
function findForms(node: any, out: any[] = []): any[] {
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((n) => findForms(n, out));
    return out;
  }
  if (node.type === "form") out.push(node);
  if (node.props) findForms(node.props.children, out);
  return out;
}

async function getTaxForm(restaurant = RESTAURANT) {
  m.requireRestaurant.mockResolvedValue(restaurant);
  const tree = await AdminSettingsPage({ searchParams: Promise.resolve({ tab: "payments" }) });
  return findForms(tree).find((f) => f.props.action?.name === "setStripeTax");
}

async function getAction() {
  const form = await getTaxForm();
  expect(form, "setStripeTax form must render for an onboarded restaurant").toBeDefined();
  return form.props.action as (fd: FormData) => Promise<void>;
}

const fd = (enabled: string | null) => {
  const f = new FormData();
  if (enabled !== null) f.set("enabled", enabled);
  return f;
};

async function run(action: (fd: FormData) => Promise<void>, form: FormData): Promise<string> {
  try {
    await action(form);
  } catch (e) {
    if (e instanceof Redirect) return e.url;
    throw e;
  }
  throw new Error("action returned without redirecting");
}

const errorOf = (url: string) => new URL(url, "http://x").searchParams.get("error");

beforeEach(() => {
  vi.clearAllMocks();
  m.stripeConfigured = true;
  m.requireRestaurant.mockResolvedValue(RESTAURANT);
  m.requireAdminRole.mockResolvedValue(undefined);
  m.auth.mockResolvedValue({ user: { adminUserId: "admin-1" } });
  m.restaurantUpdate.mockResolvedValue({});
  m.taxSettingsRetrieve.mockResolvedValue({ status: "active" });
});

describe("Payments tab renders the toggle", () => {
  it("shows the setStripeTax form with enabled=1 when tax is off", async () => {
    const form = await getTaxForm();
    expect(form).toBeDefined();
    const hidden = findInputs(form).find((i) => i.props.name === "enabled");
    expect(hidden.props.value).toBe("1");
  });

  it("adversarial: no toggle for a restaurant without a finished Stripe account", async () => {
    expect(await getTaxForm({ ...RESTAURANT, stripeOnboardingComplete: false })).toBeUndefined();
    expect(await getTaxForm({ ...RESTAURANT, stripeAccountId: null as any })).toBeUndefined();
  });
});

function findInputs(node: any, out: any[] = []): any[] {
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((n) => findInputs(n, out));
    return out;
  }
  if (node.type === "input") out.push(node);
  if (node.props) findInputs(node.props.children, out);
  return out;
}

describe("setStripeTax — enable", () => {
  it("enables when onboarded and Stripe Tax is active on the restaurant's own account", async () => {
    const action = await getAction();
    const url = await run(action, fd("1"));
    expect(url).toBe("/admin/settings?tab=payments&saved=1");
    expect(m.taxSettingsRetrieve).toHaveBeenCalledWith({ stripeAccount: "acct_A" });
    expect(m.restaurantUpdate).toHaveBeenCalledWith({ where: { id: "rest-A" }, data: { stripeTaxEnabled: true } });
    expect(m.requireAdminRole).toHaveBeenCalledWith("OWNER");
    expect(m.revalidatePath).toHaveBeenCalledWith("/admin/settings");
  });

  it("adversarial: refuses when Stripe Tax status is pending / inactive / missing", async () => {
    const action = await getAction();
    for (const status of ["pending", "inactive", undefined, "ACTIVE"]) {
      m.restaurantUpdate.mockClear();
      m.taxSettingsRetrieve.mockResolvedValue({ status });
      const url = await run(action, fd("1"));
      expect(errorOf(url), String(status)).toMatch(/Stripe Tax isn't set up/);
      expect(m.restaurantUpdate, String(status)).not.toHaveBeenCalled();
    }
  });

  it("adversarial: refuses when the restaurant is not onboarded, without calling Stripe", async () => {
    const action = await getAction();
    for (const r of [
      { ...RESTAURANT, stripeOnboardingComplete: false },
      { ...RESTAURANT, stripeAccountId: null },
    ]) {
      m.requireRestaurant.mockResolvedValue(r);
      const url = await run(action, fd("1"));
      expect(errorOf(url)).toMatch(/Connect and finish your Stripe account/);
    }
    expect(m.taxSettingsRetrieve).not.toHaveBeenCalled();
    expect(m.restaurantUpdate).not.toHaveBeenCalled();
  });

  it("adversarial: Stripe error while checking tax settings => error redirect, no update", async () => {
    const action = await getAction();
    m.taxSettingsRetrieve.mockRejectedValue(new Error("Stripe API down"));
    const url = await run(action, fd("1"));
    expect(url).toMatch(/tab=payments&error=/);
    expect(m.restaurantUpdate).not.toHaveBeenCalled();
  });

  it("adversarial: Stripe not configured => refuses enable", async () => {
    const action = await getAction();
    m.stripeConfigured = false;
    const url = await run(action, fd("1"));
    expect(errorOf(url)).toMatch(/Stripe is not configured/);
    expect(m.restaurantUpdate).not.toHaveBeenCalled();
  });
});

describe("setStripeTax — disable", () => {
  it("always allowed, even when Stripe Tax is inactive or the account is gone, and never calls Stripe", async () => {
    const action = await getAction();
    m.taxSettingsRetrieve.mockResolvedValue({ status: "inactive" });
    m.requireRestaurant.mockResolvedValue({ ...RESTAURANT, stripeAccountId: null, stripeOnboardingComplete: false, stripeTaxEnabled: true });
    const url = await run(action, fd("0"));
    expect(url).toBe("/admin/settings?tab=payments&saved=1");
    expect(m.taxSettingsRetrieve).not.toHaveBeenCalled();
    expect(m.restaurantUpdate).toHaveBeenCalledWith({ where: { id: "rest-A" }, data: { stripeTaxEnabled: false } });
  });

  it("adversarial: missing / malformed 'enabled' values are treated as disable (never as enable)", async () => {
    const action = await getAction();
    m.taxSettingsRetrieve.mockResolvedValue({ status: "inactive" });
    for (const v of [null, "", "true", "on", "yes", " 1", "01"]) {
      m.restaurantUpdate.mockClear();
      await run(action, fd(v));
      expect(m.restaurantUpdate, JSON.stringify(v)).toHaveBeenCalledWith({ where: { id: "rest-A" }, data: { stripeTaxEnabled: false } });
    }
    expect(m.taxSettingsRetrieve).not.toHaveBeenCalled();
  });
});

describe("setStripeTax — tenancy and role", () => {
  it("cross-tenant: a smuggled restaurant id / account in the form is ignored; only requireRestaurant()'s row is touched", async () => {
    const action = await getAction();
    const form = fd("1");
    form.set("restaurantId", "rest-B");
    form.set("id", "rest-B");
    form.set("stripeAccountId", "acct_B");
    await run(action, form);
    expect(m.taxSettingsRetrieve).toHaveBeenCalledWith({ stripeAccount: "acct_A" });
    expect(m.restaurantUpdate).toHaveBeenCalledTimes(1);
    expect(m.restaurantUpdate.mock.calls[0][0].where).toEqual({ id: "rest-A" });
  });

  it("cross-tenant: the action re-resolves the tenant at call time (not the one the page rendered for)", async () => {
    const action = await getAction(); // rendered for rest-A
    m.requireRestaurant.mockResolvedValue({ ...RESTAURANT, id: "rest-C", stripeAccountId: "acct_C" });
    await run(action, fd("1"));
    expect(m.taxSettingsRetrieve).toHaveBeenCalledWith({ stripeAccount: "acct_C" });
    expect(m.restaurantUpdate.mock.calls[0][0].where).toEqual({ id: "rest-C" });
  });

  it("adversarial: non-OWNER is rejected before any Stripe call or update", async () => {
    const action = await getAction();
    m.requireAdminRole.mockRejectedValue(new Error("Forbidden"));
    const url = await run(action, fd("1"));
    expect(errorOf(url)).toBe("Forbidden");
    expect(m.taxSettingsRetrieve).not.toHaveBeenCalled();
    expect(m.restaurantUpdate).not.toHaveBeenCalled();
  });

  it("adversarial: no tenant (requireRestaurant throws) => error redirect, no update", async () => {
    const action = await getAction();
    m.requireRestaurant.mockRejectedValue(new Error("Unauthorized"));
    const url = await run(action, fd("0"));
    expect(errorOf(url)).toBe("Unauthorized");
    expect(m.restaurantUpdate).not.toHaveBeenCalled();
  });
});
