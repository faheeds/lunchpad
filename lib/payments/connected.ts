import type Stripe from "stripe";
import { prisma } from "@/lib/db";
import { stripe } from "@/lib/payments/stripe";
import { logWarn } from "@/lib/log";

/**
 * Direct charges on restaurants' connected accounts.
 *
 * Since the switch to direct charges, a restaurant's orders are paid on its
 * own connected Stripe account: the Checkout Session, PaymentIntent, charge
 * and refunds all live there, and Stripe bills its processing fee to the
 * restaurant. Orders paid before the switch (destination charges), and
 * orders for restaurants that never connected Stripe, live on the platform
 * account.
 *
 * Nothing on an order records which of the two it was paid on, so every
 * call about an order's Stripe objects goes through `onOrderAccount`: it
 * tries the restaurant's connected account first and, only when Stripe
 * says the object does not exist there, the platform account.
 */

export type StripeAccountId = string | null | undefined;

export function requestOptions(
  stripeAccountId: StripeAccountId,
  extra?: Stripe.RequestOptions,
): Stripe.RequestOptions | undefined {
  if (!stripeAccountId) return extra;
  return { ...(extra ?? {}), stripeAccount: stripeAccountId };
}

export function isResourceMissing(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; raw?: { code?: string }; statusCode?: number };
  return e.code === "resource_missing" || e.raw?.code === "resource_missing";
}

/**
 * Runs `fn` against the connected account when there is one, falling back
 * to the platform account if the object is not found there (a pre-switch
 * destination charge). Any other error is rethrown untouched.
 */
export async function onOrderAccount<T>(
  stripeAccountId: StripeAccountId,
  fn: (options: Stripe.RequestOptions | undefined) => Promise<T>,
  context: string,
  extra?: Stripe.RequestOptions,
): Promise<T> {
  if (!stripeAccountId) return fn(extra);
  try {
    return await fn(requestOptions(stripeAccountId, extra));
  } catch (err) {
    if (!isResourceMissing(err)) throw err;
    logWarn("stripe_object_on_platform_account", { context, stripeAccountId });
    return fn(extra);
  }
}

/**
 * Which connected account to try first for an order's Stripe objects: the
 * account recorded on the order or weekly batch when it was charged, else
 * the restaurant's current account (orders created before accounts were
 * recorded). Null means the platform account.
 */
type OwnerRow = { stripeAccountId: string | null; restaurant: { stripeAccountId: string | null } };
const ownerSelect = {
  stripeAccountId: true,
  restaurant: { select: { stripeAccountId: true } },
} as const;

function pickAccount(row: OwnerRow | null): string | null | undefined {
  if (!row) return undefined;
  return row.stripeAccountId ?? row.restaurant.stripeAccountId ?? null;
}

/** The connected account that holds this PaymentIntent, if any. */
export async function stripeAccountForPaymentIntent(paymentIntentId: string): Promise<string | null> {
  const batch = await prisma.weeklyCheckoutBatch.findFirst({
    where: { paymentIntentId },
    select: ownerSelect,
  });
  // A batch-recorded account wins: weekly-batch orders share the batch's charge.
  if (batch?.stripeAccountId) return batch.stripeAccountId;

  const order = await prisma.order.findFirst({
    where: {
      OR: [
        { paymentIntentId },
        { deltaPaymentIntentId: paymentIntentId },
        { payment: { providerPaymentIntent: paymentIntentId } },
      ],
    },
    select: ownerSelect,
  });
  const fromOrder = pickAccount(order);
  if (fromOrder !== undefined) return fromOrder;
  return pickAccount(batch) ?? null;
}

/** The connected account that holds this Checkout Session, if any. */
export async function stripeAccountForCheckoutSession(sessionId: string): Promise<string | null> {
  const order = await prisma.order.findFirst({
    where: { OR: [{ checkoutSessionId: sessionId }, { pendingEditCheckoutSession: sessionId }] },
    select: ownerSelect,
  });
  const fromOrder = pickAccount(order);
  if (fromOrder !== undefined) return fromOrder;

  const batch = await prisma.weeklyCheckoutBatch.findFirst({
    where: { checkoutSessionId: sessionId },
    select: ownerSelect,
  });
  return pickAccount(batch) ?? null;
}

function requireStripe(): Stripe {
  if (!stripe) throw new Error("Stripe is not configured.");
  return stripe;
}

/**
 * Retrieve a Checkout Session wherever it lives. Pass the restaurant's
 * account when the caller already has it; otherwise it is looked up.
 */
export async function retrieveCheckoutSession(
  sessionId: string,
  opts: { stripeAccountId?: StripeAccountId; params?: Stripe.Checkout.SessionRetrieveParams } = {},
): Promise<Stripe.Checkout.Session> {
  const client = requireStripe();
  const account =
    opts.stripeAccountId !== undefined ? opts.stripeAccountId : await stripeAccountForCheckoutSession(sessionId);
  return onOrderAccount(
    account,
    (o) => client.checkout.sessions.retrieve(sessionId, opts.params, o),
    "checkout_session_retrieve",
  );
}

export async function expireCheckoutSession(
  sessionId: string,
  opts: { stripeAccountId?: StripeAccountId } = {},
): Promise<Stripe.Checkout.Session> {
  const client = requireStripe();
  const account =
    opts.stripeAccountId !== undefined ? opts.stripeAccountId : await stripeAccountForCheckoutSession(sessionId);
  return onOrderAccount(
    account,
    (o) => client.checkout.sessions.expire(sessionId, undefined, o),
    "checkout_session_expire",
  );
}

export async function retrievePaymentIntent(
  paymentIntentId: string,
  opts: { stripeAccountId?: StripeAccountId; params?: Stripe.PaymentIntentRetrieveParams } = {},
): Promise<Stripe.PaymentIntent> {
  const client = requireStripe();
  const account =
    opts.stripeAccountId !== undefined
      ? opts.stripeAccountId
      : await stripeAccountForPaymentIntent(paymentIntentId);
  return onOrderAccount(
    account,
    (o) => client.paymentIntents.retrieve(paymentIntentId, opts.params, o),
    "payment_intent_retrieve",
  );
}
