import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * lib/payments/checkout.ts after the switch to direct charges (PR #392).
 *
 * With a connected account: the Checkout Session AND any discount coupon are
 * created ON the restaurant's account ({stripeAccount}), with no
 * application fee / transfer_data / payment_intent_data, and automatic tax
 * only when the restaurant opted in (Restaurant.stripeTaxEnabled).
 * Without one: platform account, no stripeAccount option, automatic tax on.
 */

const m = vi.hoisted(() => ({
  sessionsCreate: vi.fn(),
  couponsCreate: vi.fn(),
  restaurantFindUnique: vi.fn(),
  orderUpdateMany: vi.fn(),
  batchUpdateMany: vi.fn(),
  logException: vi.fn(),
}));

vi.mock("@/lib/payments/stripe", () => ({
  stripe: {
    checkout: { sessions: { create: m.sessionsCreate } },
    coupons: { create: m.couponsCreate },
  },
}));
vi.mock("@/lib/db", () => ({
  prisma: {
    restaurant: { findUnique: m.restaurantFindUnique },
    order: { updateMany: m.orderUpdateMany },
    weeklyCheckoutBatch: { updateMany: m.batchUpdateMany },
  },
}));
vi.mock("@/lib/log", () => ({ logException: m.logException, logWarn: vi.fn(), logInfo: vi.fn() }));

import {
  createStripeCheckoutSession,
  createWeeklyStripeCheckoutSession,
  createOrderEditCheckoutSession,
} from "@/lib/payments/checkout";

const ACCT = "acct_1RestaurantA";
const BASE = {
  orderId: "order-1",
  orderNumber: "SL-20261218-0001",
  parentEmail: "parent@example.com",
  lineItems: [
    { name: "Lunch", description: "Mon", amountCents: 1200 },
    { name: "Lunch", description: "Tue", amountCents: 800 },
  ],
};

const params = () => m.sessionsCreate.mock.calls[0][0];
const sessionOpts = () => m.sessionsCreate.mock.calls[0][1];

function expectNoPlatformCut(p: Record<string, any>) {
  expect(p).not.toHaveProperty("payment_intent_data");
  expect(JSON.stringify(p)).not.toMatch(/application_fee|transfer_data|on_behalf_of/);
}

beforeEach(() => {
  vi.clearAllMocks();
  m.sessionsCreate.mockResolvedValue({ id: "cs_test_1", url: "https://checkout.stripe.com/c/cs_test_1" });
  m.couponsCreate.mockResolvedValue({ id: "coupon_1" });
  m.restaurantFindUnique.mockResolvedValue({ stripeTaxEnabled: false });
  m.orderUpdateMany.mockResolvedValue({ count: 1 });
  m.batchUpdateMany.mockResolvedValue({ count: 1 });
});

describe("direct charge on a connected account", () => {
  it("creates the session on the connected account with no application fee or transfer", async () => {
    await createStripeCheckoutSession({ ...BASE, stripeAccountId: ACCT });
    expect(m.sessionsCreate).toHaveBeenCalledTimes(1);
    expect(sessionOpts()).toEqual({ stripeAccount: ACCT });
    expectNoPlatformCut(params());
    expect(params().metadata).toMatchObject({ checkoutType: "order", orderId: "order-1" });
  });

  it("charges the full gross to the customer (no fee carved out of line items)", async () => {
    await createStripeCheckoutSession({ ...BASE, stripeAccountId: ACCT });
    const total = params().line_items.reduce((s: number, li: any) => s + li.price_data.unit_amount * (li.quantity ?? 1), 0);
    expect(total).toBe(2000);
  });

  it("discount coupon is minted on the SAME connected account and attached to the session", async () => {
    await createStripeCheckoutSession({ ...BASE, stripeAccountId: ACCT, discountCents: 500, discountLabel: "Sibling" });
    expect(m.couponsCreate).toHaveBeenCalledTimes(1);
    expect(m.couponsCreate.mock.calls[0][0]).toMatchObject({ amount_off: 500, duration: "once", max_redemptions: 1 });
    expect(m.couponsCreate.mock.calls[0][1]).toEqual({ stripeAccount: ACCT });
    expect(params().discounts).toEqual([{ coupon: "coupon_1" }]);
    expectNoPlatformCut(params());
  });

  it("adversarial: discount larger than the gross is clamped to the gross", async () => {
    await createStripeCheckoutSession({ ...BASE, stripeAccountId: ACCT, discountCents: 99_999 });
    expect(m.couponsCreate.mock.calls[0][0].amount_off).toBe(2000);
    expect(m.couponsCreate.mock.calls[0][1]).toEqual({ stripeAccount: ACCT });
  });

  it("weekly batch checkout is a direct charge too", async () => {
    await createWeeklyStripeCheckoutSession({ batchId: "b1", parentEmail: "p@example.com", lineItems: BASE.lineItems, stripeAccountId: ACCT });
    expect(sessionOpts()).toEqual({ stripeAccount: ACCT });
    expectNoPlatformCut(params());
    expect(params().metadata).toMatchObject({ checkoutType: "weekly_batch", batchId: "b1" });
  });

  it("order-edit (increase) checkout is a direct charge on the same account", async () => {
    await createOrderEditCheckoutSession({
      orderId: "order-1",
      orderNumber: "SL-1",
      parentEmail: "p@example.com",
      deltaCents: 350,
      newTotalCents: 2350,
      newItemsJson: "[]",
      stripeAccountId: ACCT,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    });
    expect(sessionOpts()).toEqual({ stripeAccount: ACCT });
    expectNoPlatformCut(params());
    expect(params().metadata.checkoutType).toBe("order_edit_increase");
  });
});

describe("automatic tax mirrors Restaurant.stripeTaxEnabled on direct charges", () => {
  it("stripeTaxEnabled=true => automatic_tax enabled", async () => {
    m.restaurantFindUnique.mockResolvedValue({ stripeTaxEnabled: true });
    await createStripeCheckoutSession({ ...BASE, stripeAccountId: ACCT });
    expect(params().automatic_tax).toEqual({ enabled: true });
  });

  it("stripeTaxEnabled=false => automatic_tax disabled", async () => {
    m.restaurantFindUnique.mockResolvedValue({ stripeTaxEnabled: false });
    await createStripeCheckoutSession({ ...BASE, stripeAccountId: ACCT });
    expect(params().automatic_tax).toEqual({ enabled: false });
  });

  it("looks the restaurant up by THIS connected account id (no cross-tenant tax setting)", async () => {
    await createStripeCheckoutSession({ ...BASE, stripeAccountId: ACCT });
    expect(m.restaurantFindUnique).toHaveBeenCalledTimes(1);
    expect(m.restaurantFindUnique.mock.calls[0][0]).toMatchObject({ where: { stripeAccountId: ACCT } });
  });

  it("adversarial: restaurant not found for the account => automatic_tax disabled (never assumes tax is set up)", async () => {
    m.restaurantFindUnique.mockResolvedValue(null);
    await createStripeCheckoutSession({ ...BASE, stripeAccountId: ACCT });
    expect(params().automatic_tax).toEqual({ enabled: false });
    expect(sessionOpts()).toEqual({ stripeAccount: ACCT });
  });

  it("adversarial: truthy-but-not-true flag (e.g. string 'true' from a bad row) => disabled", async () => {
    m.restaurantFindUnique.mockResolvedValue({ stripeTaxEnabled: "true" });
    await createStripeCheckoutSession({ ...BASE, stripeAccountId: ACCT });
    expect(params().automatic_tax).toEqual({ enabled: false });
  });

  it("adversarial: DB lookup failure aborts checkout before any Stripe object is created", async () => {
    m.restaurantFindUnique.mockRejectedValue(new Error("db down"));
    await expect(createStripeCheckoutSession({ ...BASE, stripeAccountId: ACCT, discountCents: 100 })).rejects.toThrow();
    expect(m.couponsCreate).not.toHaveBeenCalled();
    expect(m.sessionsCreate).not.toHaveBeenCalled();
  });
});

describe("platform account (restaurant never connected Stripe)", () => {
  it("no stripeAccount option, automatic tax on, no platform cut, no DB lookup", async () => {
    await createStripeCheckoutSession(BASE);
    expect(sessionOpts()).toBeUndefined();
    expect(params().automatic_tax).toEqual({ enabled: true });
    expectNoPlatformCut(params());
    expect(m.restaurantFindUnique).not.toHaveBeenCalled();
  });

  it("coupon is minted on the platform (no stripeAccount option)", async () => {
    await createStripeCheckoutSession({ ...BASE, discountCents: 300 });
    expect(m.couponsCreate.mock.calls[0][1]).toBeUndefined();
  });

  it("adversarial: null / empty-string account ids are treated as platform, never as stripeAccount: ''", async () => {
    for (const acct of [null, ""]) {
      vi.clearAllMocks();
      m.sessionsCreate.mockResolvedValue({ id: "cs", url: "u" });
      await createStripeCheckoutSession({ ...BASE, stripeAccountId: acct as any });
      expect(sessionOpts(), String(acct)).toBeUndefined();
      expect(params().automatic_tax).toEqual({ enabled: true });
      expect(m.restaurantFindUnique).not.toHaveBeenCalled();
    }
  });

  it("adversarial: platform flag in DB is irrelevant — platform checkouts always keep automatic tax on", async () => {
    m.restaurantFindUnique.mockResolvedValue({ stripeTaxEnabled: false });
    await createWeeklyStripeCheckoutSession({ batchId: "b2", parentEmail: "p@example.com", lineItems: BASE.lineItems });
    expect(params().automatic_tax).toEqual({ enabled: true });
  });
});

describe("recordChargeAccount — the charged account is saved for later refunds", () => {
  const EDIT = {
    orderId: "order-7",
    orderNumber: "SL-7",
    parentEmail: "p@example.com",
    deltaCents: 250,
    newTotalCents: 1250,
    newItemsJson: "[]",
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
  };

  it("order checkout records the account on the order (only), after the session is created", async () => {
    await createStripeCheckoutSession({ ...BASE, stripeAccountId: ACCT });
    expect(m.orderUpdateMany).toHaveBeenCalledTimes(1);
    expect(m.orderUpdateMany).toHaveBeenCalledWith({ where: { id: "order-1" }, data: { stripeAccountId: ACCT } });
    expect(m.batchUpdateMany).not.toHaveBeenCalled();
    expect(m.sessionsCreate.mock.invocationCallOrder[0]).toBeLessThan(m.orderUpdateMany.mock.invocationCallOrder[0]);
  });

  it("order-edit checkout records on the order", async () => {
    await createOrderEditCheckoutSession({ ...EDIT, stripeAccountId: ACCT });
    expect(m.orderUpdateMany).toHaveBeenCalledWith({ where: { id: "order-7" }, data: { stripeAccountId: ACCT } });
    expect(m.batchUpdateMany).not.toHaveBeenCalled();
  });

  it("weekly batch checkout records on the batch (only)", async () => {
    await createWeeklyStripeCheckoutSession({ batchId: "b9", parentEmail: "p@example.com", lineItems: BASE.lineItems, stripeAccountId: ACCT });
    expect(m.batchUpdateMany).toHaveBeenCalledWith({ where: { id: "b9" }, data: { stripeAccountId: ACCT } });
    expect(m.orderUpdateMany).not.toHaveBeenCalled();
  });

  it("adversarial: platform checkouts (no / null / empty account) record nothing", async () => {
    await createStripeCheckoutSession(BASE);
    await createStripeCheckoutSession({ ...BASE, stripeAccountId: null });
    await createStripeCheckoutSession({ ...BASE, stripeAccountId: "" as any });
    await createWeeklyStripeCheckoutSession({ batchId: "b1", parentEmail: "p@example.com", lineItems: BASE.lineItems });
    await createOrderEditCheckoutSession({ ...EDIT, stripeAccountId: null });
    expect(m.orderUpdateMany).not.toHaveBeenCalled();
    expect(m.batchUpdateMany).not.toHaveBeenCalled();
  });

  it("adversarial: a DB failure while recording does NOT fail checkout; it is logged", async () => {
    const err = new Error("db write failed");
    m.orderUpdateMany.mockRejectedValue(err);
    const session = await createStripeCheckoutSession({ ...BASE, stripeAccountId: ACCT });
    expect(session).toEqual({ id: "cs_test_1", url: "https://checkout.stripe.com/c/cs_test_1" });
    expect(m.logException).toHaveBeenCalledWith(err, "stripe_charge_account_record_failed");

    m.batchUpdateMany.mockRejectedValue(err);
    await expect(
      createWeeklyStripeCheckoutSession({ batchId: "b2", parentEmail: "p@example.com", lineItems: BASE.lineItems, stripeAccountId: ACCT }),
    ).resolves.toMatchObject({ id: "cs_test_1" });
  });

  it("adversarial: Stripe session creation failure => nothing is recorded", async () => {
    m.sessionsCreate.mockRejectedValue(new Error("stripe down"));
    await expect(createStripeCheckoutSession({ ...BASE, stripeAccountId: ACCT })).rejects.toThrow();
    expect(m.orderUpdateMany).not.toHaveBeenCalled();
  });

  it("adversarial: updateMany matching zero rows (unknown id) is not an error", async () => {
    m.orderUpdateMany.mockResolvedValue({ count: 0 });
    await expect(createStripeCheckoutSession({ ...BASE, orderId: "missing", stripeAccountId: ACCT })).resolves.toBeTruthy();
    expect(m.logException).not.toHaveBeenCalled();
  });
});
