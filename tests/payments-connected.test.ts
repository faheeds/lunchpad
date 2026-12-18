import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * lib/payments/connected.ts (PR #392) — routing of Stripe calls about an
 * order's objects to the restaurant's connected account, with a platform
 * fallback ONLY when Stripe says the object does not exist there
 * (resource_missing => pre-switch destination charge on the platform).
 */

const m = vi.hoisted(() => ({
  sessionsRetrieve: vi.fn(),
  sessionsExpire: vi.fn(),
  piRetrieve: vi.fn(),
  orderFindFirst: vi.fn(),
  batchFindFirst: vi.fn(),
  logWarn: vi.fn(),
}));

vi.mock("@/lib/payments/stripe", () => ({
  stripe: {
    checkout: { sessions: { retrieve: m.sessionsRetrieve, expire: m.sessionsExpire } },
    paymentIntents: { retrieve: m.piRetrieve },
  },
}));
vi.mock("@/lib/db", () => ({
  prisma: {
    order: { findFirst: m.orderFindFirst },
    weeklyCheckoutBatch: { findFirst: m.batchFindFirst },
  },
}));
vi.mock("@/lib/log", () => ({ logWarn: m.logWarn, logInfo: vi.fn(), logException: vi.fn() }));

import {
  requestOptions,
  isResourceMissing,
  onOrderAccount,
  stripeAccountForPaymentIntent,
  stripeAccountForCheckoutSession,
  retrieveCheckoutSession,
  expireCheckoutSession,
  retrievePaymentIntent,
} from "@/lib/payments/connected";

const missing = (where: "code" | "raw" = "code") =>
  where === "code"
    ? Object.assign(new Error("No such object"), { code: "resource_missing", statusCode: 404 })
    : Object.assign(new Error("No such object"), { raw: { code: "resource_missing" }, statusCode: 404 });
/** Owner row: account recorded at checkout (null = legacy/platform) + restaurant's current account. */
const owned = (acct: string | null, recorded: string | null = null) => ({
  stripeAccountId: recorded,
  restaurant: { stripeAccountId: acct },
});
const OWNER_SELECT = { stripeAccountId: true, restaurant: { select: { stripeAccountId: true } } };

beforeEach(() => {
  vi.clearAllMocks();
  m.orderFindFirst.mockReset().mockResolvedValue(null);
  m.batchFindFirst.mockReset().mockResolvedValue(null);
});

describe("requestOptions", () => {
  it("adds stripeAccount and keeps extra options", () => {
    expect(requestOptions("acct_1")).toEqual({ stripeAccount: "acct_1" });
    expect(requestOptions("acct_1", { idempotencyKey: "k" })).toEqual({ idempotencyKey: "k", stripeAccount: "acct_1" });
  });
  it("adversarial: null/undefined/'' => no stripeAccount at all (passes extra through)", () => {
    expect(requestOptions(null)).toBeUndefined();
    expect(requestOptions(undefined)).toBeUndefined();
    expect(requestOptions("")).toBeUndefined();
    expect(requestOptions(null, { idempotencyKey: "k" })).toEqual({ idempotencyKey: "k" });
  });
  it("adversarial: does not mutate the caller's extra object", () => {
    const extra = { idempotencyKey: "k" };
    requestOptions("acct_1", extra);
    expect(extra).toEqual({ idempotencyKey: "k" });
  });
});

describe("isResourceMissing", () => {
  it("true for code or raw.code resource_missing", () => {
    expect(isResourceMissing(missing("code"))).toBe(true);
    expect(isResourceMissing(missing("raw"))).toBe(true);
  });
  it("adversarial: false for other errors, bare 404s, non-objects", () => {
    expect(isResourceMissing(Object.assign(new Error("x"), { statusCode: 404 }))).toBe(false);
    expect(isResourceMissing(Object.assign(new Error("x"), { code: "account_invalid" }))).toBe(false);
    expect(isResourceMissing(Object.assign(new Error("x"), { code: "RESOURCE_MISSING" }))).toBe(false);
    expect(isResourceMissing(new Error("resource_missing"))).toBe(false); // only in message
    for (const v of [null, undefined, "resource_missing", 404, true]) expect(isResourceMissing(v)).toBe(false);
  });
});

describe("onOrderAccount", () => {
  it("no account => runs once on the platform with the extra options, never retries", async () => {
    const fn = vi.fn().mockRejectedValue(missing());
    await expect(onOrderAccount(null, fn, "t", { idempotencyKey: "k" })).rejects.toThrow();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith({ idempotencyKey: "k" });
  });

  it("connected account succeeds => single call with stripeAccount", async () => {
    const fn = vi.fn().mockResolvedValue("ok");
    await expect(onOrderAccount("acct_1", fn, "t")).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith({ stripeAccount: "acct_1" });
    expect(m.logWarn).not.toHaveBeenCalled();
  });

  it("resource_missing on connected => falls back to platform once (code)", async () => {
    const fn = vi.fn().mockRejectedValueOnce(missing("code")).mockResolvedValueOnce("platform");
    await expect(onOrderAccount("acct_1", fn, "ctx", { idempotencyKey: "k" })).resolves.toBe("platform");
    expect(fn.mock.calls).toEqual([[{ idempotencyKey: "k", stripeAccount: "acct_1" }], [{ idempotencyKey: "k" }]]);
    expect(m.logWarn).toHaveBeenCalledWith("stripe_object_on_platform_account", { context: "ctx", stripeAccountId: "acct_1" });
  });

  it("resource_missing on connected => falls back to platform (raw.code)", async () => {
    const fn = vi.fn().mockRejectedValueOnce(missing("raw")).mockResolvedValueOnce("platform");
    await expect(onOrderAccount("acct_1", fn, "ctx")).resolves.toBe("platform");
    expect(fn).toHaveBeenCalledTimes(2);
    expect(fn.mock.calls[1][0]).toBeUndefined();
  });

  it("adversarial: any other error is rethrown untouched, with NO platform fallback", async () => {
    for (const err of [
      Object.assign(new Error("rate"), { code: "rate_limit", statusCode: 429 }),
      Object.assign(new Error("perm"), { code: "account_invalid", statusCode: 403 }),
      Object.assign(new Error("api"), { statusCode: 500 }),
      Object.assign(new Error("bare 404"), { statusCode: 404 }),
      new Error("network"),
    ]) {
      const fn = vi.fn().mockRejectedValue(err);
      await expect(onOrderAccount("acct_1", fn, "t")).rejects.toBe(err);
      expect(fn, err.message).toHaveBeenCalledTimes(1);
    }
  });

  it("adversarial: missing on both accounts => platform error surfaces, exactly two attempts", async () => {
    const platformErr = missing();
    const fn = vi.fn().mockRejectedValueOnce(missing()).mockRejectedValueOnce(platformErr);
    await expect(onOrderAccount("acct_1", fn, "t")).rejects.toBe(platformErr);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe("stripeAccountForPaymentIntent", () => {
  it("checks the weekly batch FIRST; a batch-recorded account wins and the order is not consulted", async () => {
    m.batchFindFirst.mockResolvedValue(owned("acct_NOW", "acct_BATCH"));
    m.orderFindFirst.mockResolvedValue(owned("acct_NOW", "acct_ORDER"));
    await expect(stripeAccountForPaymentIntent("pi_wb")).resolves.toBe("acct_BATCH");
    expect(m.batchFindFirst).toHaveBeenCalledWith({ where: { paymentIntentId: "pi_wb" }, select: OWNER_SELECT });
    expect(m.orderFindFirst).not.toHaveBeenCalled();
  });

  it("then matches order.paymentIntentId / deltaPaymentIntentId / payment.providerPaymentIntent with the new select", async () => {
    m.orderFindFirst.mockResolvedValue(owned("acct_O"));
    await expect(stripeAccountForPaymentIntent("pi_1")).resolves.toBe("acct_O");
    const arg = m.orderFindFirst.mock.calls[0][0];
    expect(arg.where.OR).toEqual([
      { paymentIntentId: "pi_1" },
      { deltaPaymentIntentId: "pi_1" },
      { payment: { providerPaymentIntent: "pi_1" } },
    ]);
    expect(arg.select).toEqual(OWNER_SELECT);
  });

  it("order-recorded account wins over the restaurant's current account: disconnect (null) and reconnect (different id)", async () => {
    m.orderFindFirst.mockResolvedValue(owned(null, "acct_OLD"));
    await expect(stripeAccountForPaymentIntent("pi_a")).resolves.toBe("acct_OLD");
    m.orderFindFirst.mockResolvedValue(owned("acct_NEW", "acct_OLD"));
    await expect(stripeAccountForPaymentIntent("pi_b")).resolves.toBe("acct_OLD");
  });

  it("legacy order (nothing recorded) falls back to the restaurant's current account, then platform", async () => {
    m.orderFindFirst.mockResolvedValue(owned("acct_NOW", null));
    await expect(stripeAccountForPaymentIntent("pi_c")).resolves.toBe("acct_NOW");
    m.orderFindFirst.mockResolvedValue(owned(null, null));
    await expect(stripeAccountForPaymentIntent("pi_d")).resolves.toBeNull();
  });

  it("legacy batch (nothing recorded) with a matching order: the order decides", async () => {
    m.batchFindFirst.mockResolvedValue(owned("acct_NOW", null));
    m.orderFindFirst.mockResolvedValue(owned("acct_NOW", "acct_ORDER"));
    await expect(stripeAccountForPaymentIntent("pi_e")).resolves.toBe("acct_ORDER");
  });

  it("legacy batch and no order: batch's restaurant account, then platform", async () => {
    m.batchFindFirst.mockResolvedValue(owned("acct_B", null));
    await expect(stripeAccountForPaymentIntent("pi_f")).resolves.toBe("acct_B");
    m.batchFindFirst.mockResolvedValue(owned(null, null));
    await expect(stripeAccountForPaymentIntent("pi_g")).resolves.toBeNull();
  });

  it("adversarial: order row exists with restaurant unconnected and nothing recorded => null, even if a legacy batch has an account", async () => {
    // pickAccount(order) === null (not undefined) short-circuits the batch fallback.
    m.batchFindFirst.mockResolvedValue(owned("acct_other", null));
    m.orderFindFirst.mockResolvedValue(owned(null, null));
    await expect(stripeAccountForPaymentIntent("pi_3")).resolves.toBeNull();
  });

  it("adversarial: unknown PaymentIntent => null (platform)", async () => {
    await expect(stripeAccountForPaymentIntent("pi_unknown")).resolves.toBeNull();
  });
});

describe("stripeAccountForCheckoutSession", () => {
  it("matches order.checkoutSessionId / pendingEditCheckoutSession with the new select; batch not consulted when an order matches", async () => {
    m.orderFindFirst.mockResolvedValue(owned("acct_O"));
    await expect(stripeAccountForCheckoutSession("cs_1")).resolves.toBe("acct_O");
    expect(m.orderFindFirst.mock.calls[0][0]).toEqual({
      where: { OR: [{ checkoutSessionId: "cs_1" }, { pendingEditCheckoutSession: "cs_1" }] },
      select: OWNER_SELECT,
    });
    expect(m.batchFindFirst).not.toHaveBeenCalled();
  });

  it("order-recorded account wins after disconnect / reconnect", async () => {
    m.orderFindFirst.mockResolvedValue(owned(null, "acct_OLD"));
    await expect(stripeAccountForCheckoutSession("cs_a")).resolves.toBe("acct_OLD");
    m.orderFindFirst.mockResolvedValue(owned("acct_NEW", "acct_OLD"));
    await expect(stripeAccountForCheckoutSession("cs_b")).resolves.toBe("acct_OLD");
  });

  it("falls through to weeklyCheckoutBatch.checkoutSessionId; batch-recorded account wins over restaurant's current", async () => {
    m.batchFindFirst.mockResolvedValue(owned("acct_NEW", "acct_BATCH"));
    await expect(stripeAccountForCheckoutSession("cs_2")).resolves.toBe("acct_BATCH");
    expect(m.batchFindFirst.mock.calls[0][0]).toEqual({ where: { checkoutSessionId: "cs_2" }, select: OWNER_SELECT });
  });

  it("legacy batch (nothing recorded) => restaurant's current account, then platform", async () => {
    m.batchFindFirst.mockResolvedValue(owned("acct_B", null));
    await expect(stripeAccountForCheckoutSession("cs_3")).resolves.toBe("acct_B");
    m.batchFindFirst.mockResolvedValue(owned(null, null));
    await expect(stripeAccountForCheckoutSession("cs_4")).resolves.toBeNull();
  });

  it("adversarial: unknown session => null", async () => {
    await expect(stripeAccountForCheckoutSession("cs_x")).resolves.toBeNull();
  });
});

describe("retrieve / expire helpers", () => {
  it("retrieveCheckoutSession looks up the account and calls Stripe on it", async () => {
    m.orderFindFirst.mockResolvedValue(owned("acct_O"));
    m.sessionsRetrieve.mockResolvedValue({ id: "cs_1" });
    await retrieveCheckoutSession("cs_1", { params: { expand: ["line_items"] } });
    expect(m.sessionsRetrieve).toHaveBeenCalledWith("cs_1", { expand: ["line_items"] }, { stripeAccount: "acct_O" });
  });

  it("explicit stripeAccountId (incl. null) skips the DB lookup", async () => {
    m.sessionsRetrieve.mockResolvedValue({ id: "cs_1" });
    await retrieveCheckoutSession("cs_1", { stripeAccountId: "acct_X" });
    await retrieveCheckoutSession("cs_1", { stripeAccountId: null });
    expect(m.orderFindFirst).not.toHaveBeenCalled();
    expect(m.sessionsRetrieve.mock.calls[0][2]).toEqual({ stripeAccount: "acct_X" });
    expect(m.sessionsRetrieve.mock.calls[1][2]).toBeUndefined();
  });

  it("expireCheckoutSession: pre-switch session falls back to the platform", async () => {
    m.orderFindFirst.mockResolvedValue(owned("acct_O"));
    m.sessionsExpire.mockRejectedValueOnce(missing()).mockResolvedValueOnce({ id: "cs_old", status: "expired" });
    await expect(expireCheckoutSession("cs_old")).resolves.toMatchObject({ status: "expired" });
    expect(m.sessionsExpire.mock.calls).toEqual([
      ["cs_old", undefined, { stripeAccount: "acct_O" }],
      ["cs_old", undefined, undefined],
    ]);
  });

  it("adversarial: expire on a completed session (invalid_request, not missing) is NOT retried on the platform", async () => {
    m.orderFindFirst.mockResolvedValue(owned("acct_O"));
    const err = Object.assign(new Error("Only open sessions can be expired"), { code: "checkout_session_not_open" });
    m.sessionsExpire.mockRejectedValueOnce(err);
    await expect(expireCheckoutSession("cs_done")).rejects.toBe(err);
    expect(m.sessionsExpire).toHaveBeenCalledTimes(1);
  });

  it("retrievePaymentIntent looks up via PaymentIntent and passes params through", async () => {
    m.batchFindFirst.mockResolvedValue(owned("acct_B"));
    m.piRetrieve.mockResolvedValue({ id: "pi_1" });
    await retrievePaymentIntent("pi_1", { params: { expand: ["latest_charge"] } });
    expect(m.piRetrieve).toHaveBeenCalledWith("pi_1", { expand: ["latest_charge"] }, { stripeAccount: "acct_B" });
  });

  it("adversarial: unknown PaymentIntent goes straight to the platform with no retry", async () => {
    const err = missing();
    m.piRetrieve.mockRejectedValueOnce(err);
    await expect(retrievePaymentIntent("pi_zz")).rejects.toBe(err);
    expect(m.piRetrieve).toHaveBeenCalledTimes(1);
    expect(m.piRetrieve.mock.calls[0][2]).toBeUndefined();
  });
});
