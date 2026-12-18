import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  auth: vi.fn(),
  findUnique: vi.fn(),
  findMany: vi.fn(),
  retrieve: vi.fn(),
  settle: vi.fn(),
  cancelAbandoned: vi.fn(),
  orderFindFirst: vi.fn(),
  batchFindFirst: vi.fn(),
}));

vi.mock("@/lib/mobile-bearer", () => ({
  requireMobileAuth: m.auth,
  options: () => new Response(null, { status: 204 }),
  jsonOk: (d: unknown) => Response.json(d, { status: 200 }),
  jsonErr: (msg: string, status = 400) => Response.json({ error: msg }, { status }),
}));
// retrieveCheckoutSession (lib/payments/connected) resolves the restaurant's
// connected account from the session id via order/weekly-batch lookups.
vi.mock("@/lib/db", () => ({
  prisma: {
    order: { findUnique: m.findUnique, findMany: m.findMany, findFirst: m.orderFindFirst },
    weeklyCheckoutBatch: { findFirst: m.batchFindFirst },
  },
}));
vi.mock("@/lib/payments/stripe", () => ({ stripe: { checkout: { sessions: { retrieve: m.retrieve } } } }));
vi.mock("@/lib/pending-orders", () => ({
  settlePendingOrder: m.settle,
  cancelAbandonedOrder: m.cancelAbandoned,
}));

import { POST, DELETE } from "@/app/api/mobile/native/orders/[orderId]/pending/route";

const ctx = { params: Promise.resolve({ orderId: "o1" }) };
const future = new Date(Date.now() + 3600_000);
const order = (over: Record<string, unknown> = {}) => ({
  id: "o1",
  status: "PENDING",
  parentUserId: "p1",
  restaurantId: "r1",
  checkoutSessionId: "cs_1",
  deliveryDate: { cutoffAt: future },
  ...over,
});
const req = {} as never;

beforeEach(() => {
  vi.clearAllMocks();
  m.auth.mockResolvedValue({ parentUserId: "p1", restaurantId: "r1" });
  m.findUnique.mockResolvedValue(order());
  m.findMany.mockResolvedValue([]);
  m.orderFindFirst.mockResolvedValue({ stripeAccountId: null, restaurant: { stripeAccountId: null } });
  m.batchFindFirst.mockResolvedValue(null);
});

describe("POST resume", () => {
  it("returns the checkout url while the session is open", async () => {
    m.retrieve.mockResolvedValue({ status: "open", payment_status: "unpaid", url: "https://stripe/x" });
    const res = await POST(req, ctx);
    expect(await res.json()).toEqual({ action: "checkout", checkoutUrl: "https://stripe/x" });
    expect(m.settle).not.toHaveBeenCalled();
  });
  it("direct charge: retrieves the session on the restaurant's connected account", async () => {
    m.orderFindFirst.mockResolvedValue({ stripeAccountId: null, restaurant: { stripeAccountId: "acct_R1" } });
    m.retrieve.mockResolvedValue({ status: "open", payment_status: "unpaid", url: "https://stripe/y" });
    const res = await POST(req, ctx);
    expect(await res.json()).toEqual({ action: "checkout", checkoutUrl: "https://stripe/y" });
    expect(m.retrieve).toHaveBeenCalledTimes(1);
    expect(m.retrieve.mock.calls[0][0]).toBe("cs_1");
    expect(m.retrieve.mock.calls[0][2]).toEqual({ stripeAccount: "acct_R1" });
    expect(m.orderFindFirst.mock.calls[0][0].where.OR).toEqual(
      expect.arrayContaining([{ checkoutSessionId: "cs_1" }, { pendingEditCheckoutSession: "cs_1" }]),
    );
  });
  it("recorded account on the order wins after the restaurant switched Stripe accounts", async () => {
    m.orderFindFirst.mockResolvedValue({ stripeAccountId: "acct_OLD", restaurant: { stripeAccountId: "acct_NEW" } });
    m.retrieve.mockResolvedValue({ status: "open", payment_status: "unpaid", url: "https://stripe/z" });
    await POST(req, ctx);
    expect(m.retrieve.mock.calls[0][2]).toEqual({ stripeAccount: "acct_OLD" });
  });
  it("adversarial: pre-switch session missing on the connected account falls back to the platform", async () => {
    m.orderFindFirst.mockResolvedValue({ stripeAccountId: null, restaurant: { stripeAccountId: "acct_R1" } });
    m.retrieve
      .mockRejectedValueOnce(Object.assign(new Error("No such checkout.session"), { code: "resource_missing" }))
      .mockResolvedValueOnce({ status: "open", payment_status: "unpaid", url: "https://stripe/old" });
    expect(await (await POST(req, ctx)).json()).toEqual({ action: "checkout", checkoutUrl: "https://stripe/old" });
    expect(m.retrieve).toHaveBeenCalledTimes(2);
    expect(m.retrieve.mock.calls[1][2]).toBeUndefined();
  });
  it("settles an expired session and reports expired", async () => {
    m.retrieve.mockResolvedValue({ status: "expired", payment_status: "unpaid", url: null });
    m.settle.mockResolvedValue("cancelled");
    expect(await (await POST(req, ctx)).json()).toEqual({ action: "expired" });
  });
  it("reports paid when the session was actually paid", async () => {
    m.retrieve.mockResolvedValue({ status: "complete", payment_status: "paid", url: null });
    m.settle.mockResolvedValue("paid");
    expect(await (await POST(req, ctx)).json()).toEqual({ action: "paid" });
  });
  it("refuses another parent's order", async () => {
    m.findUnique.mockResolvedValue(order({ parentUserId: "other" }));
    expect((await POST(req, ctx)).status).toBe(403);
  });
  it("expires instead of resuming after the cutoff", async () => {
    m.findUnique.mockResolvedValue(order({ deliveryDate: { cutoffAt: new Date(Date.now() - 1000) } }));
    m.settle.mockResolvedValue("cancelled");
    expect(await (await POST(req, ctx)).json()).toEqual({ action: "expired" });
    expect(m.retrieve).not.toHaveBeenCalled();
  });
});

describe("DELETE cancel", () => {
  it("expires the session then cancels, including batch siblings", async () => {
    m.settle.mockResolvedValue("cancelled");
    m.findMany.mockResolvedValue([{ id: "o2" }]);
    const res = await DELETE(req, ctx);
    expect(await res.json()).toEqual({ ok: true, action: "cancelled" });
    expect(m.settle).toHaveBeenCalledWith(expect.anything(), { expireOpen: true });
    expect(m.cancelAbandoned).toHaveBeenCalledWith("o2", "parent_cancelled_batch");
  });
  it("never cancels a payment that went through", async () => {
    m.settle.mockResolvedValue("paid");
    expect(await (await DELETE(req, ctx)).json()).toEqual({ ok: true, action: "paid" });
    expect(m.cancelAbandoned).not.toHaveBeenCalled();
  });
  it("409s when Stripe state is unknown", async () => {
    m.settle.mockResolvedValue("unknown");
    expect((await DELETE(req, ctx)).status).toBe(409);
  });
});
