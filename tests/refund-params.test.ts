import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * createRefund after the switch to direct charges (PR #392).
 *
 * - Direct charge: the charge lives on the restaurant's connected account,
 *   so refunds.create must carry { stripeAccount } and must NEVER set
 *   reverse_transfer (there is no transfer on a direct charge).
 * - Pre-switch destination charge: lives on the platform; refund still
 *   reverses the transfer so it is pulled back from the restaurant.
 * - The account is looked up from the order / weekly batch that owns the
 *   PaymentIntent unless the caller passes a stripeAccountId hint
 *   (null hint = "platform, don't look anything up").
 */

const m = vi.hoisted(() => ({
  retrieve: vi.fn(),
  create: vi.fn(),
  orderFindFirst: vi.fn(),
  batchFindFirst: vi.fn(),
  logWarn: vi.fn(),
}));

vi.mock("@/lib/payments/stripe", () => ({
  stripe: {
    paymentIntents: { retrieve: (...a: unknown[]) => m.retrieve(...a) },
    refunds: { create: (...a: unknown[]) => m.create(...a) },
  },
}));
vi.mock("@/lib/db", () => ({
  prisma: {
    order: { findFirst: (...a: unknown[]) => m.orderFindFirst(...a) },
    weeklyCheckoutBatch: { findFirst: (...a: unknown[]) => m.batchFindFirst(...a) },
  },
}));
vi.mock("@/lib/log", () => ({ logWarn: m.logWarn, logInfo: vi.fn(), logException: vi.fn() }));

import { createRefund } from "@/lib/payments/refund-params";

const missing = () => Object.assign(new Error("No such payment_intent"), { code: "resource_missing", statusCode: 404 });
// Owner row as selected by lib/payments/connected: the account recorded on the
// order/batch at checkout (null for legacy rows) + the restaurant's current one.
const ownedBy = (acct: string | null, recorded: string | null = null) => ({
  stripeAccountId: recorded,
  restaurant: { stripeAccountId: acct },
});

beforeEach(() => {
  vi.clearAllMocks();
  m.retrieve.mockReset();
  m.create.mockReset().mockResolvedValue({ id: "re_1" });
  // Default: the PaymentIntent belongs to no known order/batch => platform.
  m.orderFindFirst.mockReset().mockResolvedValue(null);
  m.batchFindFirst.mockReset().mockResolvedValue(null);
});

describe("createRefund — platform account (legacy / never-connected)", () => {
  it("reverses the transfer for destination charges", async () => {
    m.retrieve.mockResolvedValue({ transfer_data: { destination: "acct_1" } });
    await createRefund({ payment_intent: "pi_1", amount: 500 }, { idempotencyKey: "k" });
    expect(m.create).toHaveBeenCalledTimes(1);
    expect(m.create).toHaveBeenCalledWith(
      { payment_intent: "pi_1", amount: 500, reverse_transfer: true },
      { idempotencyKey: "k" },
    );
  });

  it("leaves platform-only charges untouched", async () => {
    m.retrieve.mockResolvedValue({ transfer_data: null });
    await createRefund({ payment_intent: "pi_2" });
    expect(m.create).toHaveBeenCalledWith({ payment_intent: "pi_2" }, undefined);
  });

  it("still refunds if the transfer lookup fails (and logs it)", async () => {
    m.retrieve.mockRejectedValue(new Error("boom"));
    await createRefund({ payment_intent: "pi_3" });
    expect(m.create).toHaveBeenCalledWith({ payment_intent: "pi_3" }, undefined);
    expect(m.logWarn).toHaveBeenCalledWith("refund_transfer_lookup_failed", expect.objectContaining({ paymentIntentId: "pi_3" }));
  });

  it("caller-specified reverse_transfer:false is respected (no lookup override)", async () => {
    m.retrieve.mockResolvedValue({ transfer_data: { destination: "acct_1" } });
    await createRefund({ payment_intent: "pi_4", reverse_transfer: false });
    expect(m.retrieve).not.toHaveBeenCalled();
    expect(m.create).toHaveBeenCalledWith({ payment_intent: "pi_4", reverse_transfer: false }, undefined);
  });

  it("order whose restaurant has no connected account => platform, single attempt", async () => {
    m.orderFindFirst.mockResolvedValue(ownedBy(null));
    m.retrieve.mockResolvedValue({ transfer_data: null });
    await createRefund({ payment_intent: "pi_5" });
    expect(m.create).toHaveBeenCalledTimes(1);
    expect(m.create.mock.calls[0][1]).toBeUndefined();
  });
});

describe("createRefund — direct charge on the restaurant's connected account", () => {
  it("looks up the owner account and refunds there with {stripeAccount}, never reverse_transfer", async () => {
    m.orderFindFirst.mockResolvedValue(ownedBy("acct_R1"));
    await createRefund({ payment_intent: "pi_d1", amount: 700 });
    expect(m.create).toHaveBeenCalledTimes(1);
    const [params, opts] = m.create.mock.calls[0];
    expect(params).toEqual({ payment_intent: "pi_d1", amount: 700 });
    expect(params).not.toHaveProperty("reverse_transfer");
    expect(opts).toEqual({ stripeAccount: "acct_R1" });
    // A platform-side PI lookup would 404 for a direct charge — must not happen.
    expect(m.retrieve).not.toHaveBeenCalled();
  });

  it("DB lookup matches paymentIntentId, deltaPaymentIntentId and payment.providerPaymentIntent", async () => {
    m.orderFindFirst.mockResolvedValue(ownedBy("acct_R1"));
    await createRefund({ payment_intent: "pi_d2" });
    const where = m.orderFindFirst.mock.calls[0][0].where;
    expect(where.OR).toEqual(
      expect.arrayContaining([
        { paymentIntentId: "pi_d2" },
        { deltaPaymentIntentId: "pi_d2" },
        { payment: { providerPaymentIntent: "pi_d2" } },
      ]),
    );
  });

  it("weekly batch PaymentIntent resolves via weeklyCheckoutBatch when no order matches", async () => {
    m.batchFindFirst.mockResolvedValue(ownedBy("acct_B1"));
    await createRefund({ payment_intent: "pi_batch" });
    expect(m.batchFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { paymentIntentId: "pi_batch" } }));
    expect(m.create.mock.calls[0][1]).toEqual({ stripeAccount: "acct_B1" });
  });

  it("idempotencyKey is preserved on the connected account", async () => {
    m.orderFindFirst.mockResolvedValue(ownedBy("acct_R1"));
    await createRefund({ payment_intent: "pi_d3" }, { idempotencyKey: "cancel-o1" });
    expect(m.create.mock.calls[0][1]).toEqual({ idempotencyKey: "cancel-o1", stripeAccount: "acct_R1" });
  });

  it("adversarial: caller-supplied reverse_transfer:true on a direct charge is passed through unchanged (documents behaviour)", async () => {
    // createRefund only *adds* reverse_transfer on the platform path; it does not
    // strip one the caller set. No caller in the codebase sets it today.
    m.orderFindFirst.mockResolvedValue(ownedBy("acct_R1"));
    await createRefund({ payment_intent: "pi_d4", reverse_transfer: true });
    expect(m.create.mock.calls[0]).toEqual([{ payment_intent: "pi_d4", reverse_transfer: true }, { stripeAccount: "acct_R1" }]);
  });
});

describe("createRefund — account recorded at checkout wins over the restaurant's current account", () => {
  it("restaurant disconnected (current account null) => still refunds on the recorded account", async () => {
    m.orderFindFirst.mockResolvedValue(ownedBy(null, "acct_OLD"));
    await createRefund({ payment_intent: "pi_r1" }, { idempotencyKey: "k" });
    expect(m.create).toHaveBeenCalledTimes(1);
    expect(m.create.mock.calls[0]).toEqual([{ payment_intent: "pi_r1" }, { idempotencyKey: "k", stripeAccount: "acct_OLD" }]);
    expect(m.retrieve).not.toHaveBeenCalled();
  });

  it("restaurant reconnected with a different account => refunds on the recorded (old) account", async () => {
    m.orderFindFirst.mockResolvedValue(ownedBy("acct_NEW", "acct_OLD"));
    await createRefund({ payment_intent: "pi_r2" });
    expect(m.create.mock.calls[0][1]).toEqual({ stripeAccount: "acct_OLD" });
  });

  it("weekly batch: batch-recorded account wins for the shared PaymentIntent, order row not consulted", async () => {
    m.batchFindFirst.mockResolvedValue(ownedBy("acct_NEW", "acct_BATCH"));
    m.orderFindFirst.mockResolvedValue(ownedBy("acct_NEW", null));
    await createRefund({ payment_intent: "pi_wb" });
    expect(m.create.mock.calls[0][1]).toEqual({ stripeAccount: "acct_BATCH" });
    expect(m.orderFindFirst).not.toHaveBeenCalled();
  });

  it("adversarial: legacy row (nothing recorded) after a disconnect => platform; a pre-switch destination charge still reverses its transfer", async () => {
    m.orderFindFirst.mockResolvedValue(ownedBy(null, null));
    m.retrieve.mockResolvedValue({ transfer_data: { destination: "acct_OLD" } });
    await createRefund({ payment_intent: "pi_legacy" });
    expect(m.create).toHaveBeenCalledTimes(1);
    expect(m.create.mock.calls[0]).toEqual([{ payment_intent: "pi_legacy", reverse_transfer: true }, undefined]);
  });
});

describe("createRefund — stripeAccountId hint", () => {
  it("explicit string hint skips the DB lookup and uses that account", async () => {
    await createRefund({ payment_intent: "pi_h1" }, { idempotencyKey: "edit-orphan-cs_1", stripeAccountId: "acct_EVT" });
    expect(m.orderFindFirst).not.toHaveBeenCalled();
    expect(m.batchFindFirst).not.toHaveBeenCalled();
    expect(m.create).toHaveBeenCalledWith({ payment_intent: "pi_h1" }, { idempotencyKey: "edit-orphan-cs_1", stripeAccount: "acct_EVT" });
  });

  it("explicit null hint skips the DB lookup and uses the platform (with reverse_transfer check)", async () => {
    m.orderFindFirst.mockResolvedValue(ownedBy("acct_SHOULD_NOT_BE_USED"));
    m.retrieve.mockResolvedValue({ transfer_data: { destination: "acct_old" } });
    await createRefund({ payment_intent: "pi_h2" }, { idempotencyKey: "k2", stripeAccountId: null });
    expect(m.orderFindFirst).not.toHaveBeenCalled();
    expect(m.create).toHaveBeenCalledTimes(1);
    expect(m.create).toHaveBeenCalledWith({ payment_intent: "pi_h2", reverse_transfer: true }, { idempotencyKey: "k2" });
  });

  it("the hint itself never leaks into Stripe request options", async () => {
    m.retrieve.mockResolvedValue({ transfer_data: null });
    await createRefund({ payment_intent: "pi_h3" }, { stripeAccountId: null });
    const opts = m.create.mock.calls[0][1];
    expect(opts === undefined || !("stripeAccountId" in opts)).toBe(true);
  });

  it("no payment_intent (charge-only refund) and no hint => platform, no DB lookup", async () => {
    await createRefund({ charge: "ch_1" });
    expect(m.orderFindFirst).not.toHaveBeenCalled();
    expect(m.retrieve).not.toHaveBeenCalled();
    expect(m.create).toHaveBeenCalledWith({ charge: "ch_1" }, undefined);
  });
});

describe("createRefund — fallback to the platform for pre-switch charges", () => {
  it("connected account says resource_missing => retries once on the platform with reverse_transfer and the same idempotency key", async () => {
    m.orderFindFirst.mockResolvedValue(ownedBy("acct_R1"));
    m.retrieve.mockResolvedValue({ transfer_data: { destination: "acct_R1" } });
    m.create.mockRejectedValueOnce(missing()).mockResolvedValueOnce({ id: "re_platform" });

    const r = await createRefund({ payment_intent: "pi_old", amount: 300 }, { idempotencyKey: "cancel-o9" });

    expect(r).toEqual({ id: "re_platform" });
    expect(m.create).toHaveBeenCalledTimes(2);
    expect(m.create.mock.calls[0]).toEqual([
      { payment_intent: "pi_old", amount: 300 },
      { idempotencyKey: "cancel-o9", stripeAccount: "acct_R1" },
    ]);
    expect(m.create.mock.calls[1]).toEqual([
      { payment_intent: "pi_old", amount: 300, reverse_transfer: true },
      { idempotencyKey: "cancel-o9" },
    ]);
    expect(m.logWarn).toHaveBeenCalledWith("stripe_object_on_platform_account", expect.objectContaining({ context: "refund_create" }));
  });

  it("resource_missing reported only on raw.code also triggers the fallback", async () => {
    m.orderFindFirst.mockResolvedValue(ownedBy("acct_R1"));
    m.retrieve.mockResolvedValue({ transfer_data: null });
    m.create.mockRejectedValueOnce(Object.assign(new Error("x"), { raw: { code: "resource_missing" } })).mockResolvedValueOnce({ id: "re_2" });
    await expect(createRefund({ payment_intent: "pi_old2" })).resolves.toEqual({ id: "re_2" });
    expect(m.create).toHaveBeenCalledTimes(2);
  });

  it("adversarial: other connected-account errors (e.g. charge_already_refunded) are rethrown, NO platform retry", async () => {
    m.orderFindFirst.mockResolvedValue(ownedBy("acct_R1"));
    const err = Object.assign(new Error("already refunded"), { code: "charge_already_refunded" });
    m.create.mockRejectedValueOnce(err);
    await expect(createRefund({ payment_intent: "pi_d9" })).rejects.toBe(err);
    expect(m.create).toHaveBeenCalledTimes(1);
  });

  it("adversarial: permission / revoked-account errors are rethrown, NO platform retry", async () => {
    m.orderFindFirst.mockResolvedValue(ownedBy("acct_revoked"));
    const err = Object.assign(new Error("The provided key does not have access to account"), {
      type: "StripePermissionError",
      code: "account_invalid",
      statusCode: 403,
    });
    m.create.mockRejectedValueOnce(err);
    await expect(createRefund({ payment_intent: "pi_d10" })).rejects.toBe(err);
    expect(m.create).toHaveBeenCalledTimes(1);
  });

  it("adversarial: missing on BOTH accounts surfaces the platform error (no infinite retry)", async () => {
    m.orderFindFirst.mockResolvedValue(ownedBy("acct_R1"));
    m.retrieve.mockRejectedValue(missing());
    const platformErr = missing();
    m.create.mockRejectedValueOnce(missing()).mockRejectedValueOnce(platformErr);
    await expect(createRefund({ payment_intent: "pi_ghost" })).rejects.toBe(platformErr);
    expect(m.create).toHaveBeenCalledTimes(2);
  });

  it("adversarial: platform-only refund that is resource_missing is NOT retried anywhere", async () => {
    m.retrieve.mockResolvedValue({ transfer_data: null });
    const err = missing();
    m.create.mockRejectedValueOnce(err);
    await expect(createRefund({ payment_intent: "pi_p" })).rejects.toBe(err);
    expect(m.create).toHaveBeenCalledTimes(1);
  });
});
