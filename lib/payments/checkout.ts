import Stripe from "stripe";
import { stripe } from "@/lib/payments/stripe";
import { env } from "@/lib/env";
import { prisma } from "@/lib/db";
import { requestOptions } from "@/lib/payments/connected";
import { formatCurrency } from "@/lib/utils";
import { logException } from "@/lib/log";

/**
 * Wraps a Stripe API call so its raw error never reaches a customer-facing
 * response. Every order/weekly-checkout route ultimately catches whatever
 * this throws and forwards `err.message` straight back to the browser/app
 * as JSON -- so an unsanitized Stripe error (e.g. an expired/revoked secret
 * key: "Expired API Key provided: sk_live_...1iCU3t") was showing up
 * verbatim in an alert dialog on a customer's phone, key fragment and all.
 * The real error still goes to Sentry/logs in full for us to act on; the
 * customer just sees a safe, generic message.
 */
async function callStripe<T>(fn: () => Promise<T>, event: string): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    logException(err, event);
    throw new Error(
      "We couldn't start checkout right now. Please try again in a few minutes, or contact the restaurant if this keeps happening."
    );
  }
}

type SharedLineItem = {
  name: string;
  description: string;
  amountCents: number;
};

type SharedCheckoutArgs = {
  parentEmail: string;
  successUrl: string;
  cancelUrl: string;
  metadata: Record<string, string>;
  lineItems: SharedLineItem[];
  /** Stripe Connect: the restaurant's connected account ID (acct_xxx). */
  stripeAccountId?: string | null;
  /** Optional discount to apply at Stripe Checkout. We create a one-time
   *  coupon for this exact amount and attach it via the `discounts` field
   *  so the customer sees the discount line natively on the Stripe page
   *  + the resulting Stripe Receipt. Set to 0 / omitted = no discount. */
  discountCents?: number;
  /** Human-readable label that shows up as the coupon name on Stripe
   *  (and on the customer receipt). Defaults to "Discount". */
  discountLabel?: string;
  /** Unix timestamp (seconds) for when the Checkout session expires.
   *  Used by the order-edit increase flow to align session expiry with
   *  the delivery cutoff. Must be at least 30 minutes in the future.
   *  Omit to use Stripe's default (24 hours). */
  expiresAt?: number;
};

type OrderCheckoutArgs = {
  orderId: string;
  orderNumber: string;
  parentEmail: string;
  lineItems: SharedLineItem[];
  stripeAccountId?: string | null;
  /** Optional overrides — used by the mobile API to redirect back into the app */
  successUrl?: string;
  cancelUrl?: string;
  /** See discountCents on SharedCheckoutArgs. */
  discountCents?: number;
  discountLabel?: string;
  /** Unix seconds; see SharedCheckoutArgs.expiresAt. */
  expiresAt?: number;
};

type WeeklyBatchCheckoutArgs = {
  batchId: string;
  parentEmail: string;
  lineItems: SharedLineItem[];
  stripeAccountId?: string | null;
  /** Optional overrides so the redirect lands on the tenant subdomain. */
  successUrl?: string;
  cancelUrl?: string;
  /** See discountCents on SharedCheckoutArgs. */
  discountCents?: number;
  discountLabel?: string;
};

async function createSession(args: SharedCheckoutArgs) {
  const foodTaxCode = process.env.STRIPE_FOOD_TAX_CODE?.trim() || undefined;
  if (!stripe) {
    throw new Error("Stripe is not configured. Add STRIPE_SECRET_KEY to continue.");
  }
  // Rebind to a local const -- TS doesn't narrow the imported `stripe`
  // binding through the closures passed to callStripe() below.
  const client = stripe;

  const grossCents = args.lineItems.reduce((sum, item) => sum + item.amountCents, 0);
  const discountCents = args.discountCents && args.discountCents > 0 ? args.discountCents : 0;
  // Clamp the discount to the gross — Stripe rejects a coupon larger than
  // the subtotal at the API level, but we belt-and-suspenders here too.
  const safeDiscountCents = Math.min(discountCents, grossCents);

  // Direct charges: when the restaurant has connected Stripe, the whole
  // Checkout Session is created ON its connected account (Stripe-Account
  // header). The restaurant is the seller, its branding shows on Checkout,
  // Stripe bills its processing fee to the restaurant, and LunchPad takes no
  // application fee -- LunchPad's revenue is the monthly subscription only.
  // Restaurants that never connected Stripe still check out on the
  // platform account, exactly as before.
  const connectedAccount = args.stripeAccountId || null;
  const stripeOpts = requestOptions(connectedAccount);

  // Sales tax: on a direct charge the restaurant is the seller of record, so
  // Stripe Tax runs on its account and only if the restaurant opted in (it
  // must have Stripe Tax set up there, or Stripe rejects the session).
  // Platform-account checkouts keep automatic tax on, as before.
  let automaticTax = true;
  if (connectedAccount) {
    const r = await prisma.restaurant.findUnique({
      where: { stripeAccountId: connectedAccount },
      select: { stripeTaxEnabled: true },
    });
    automaticTax = r?.stripeTaxEnabled === true;
  }

  // If there's a discount, mint a one-time Stripe coupon and attach it.
  // We create per-checkout coupons rather than caching by discountId
  // because (a) the discount amount can change between sessions if
  // percentages apply to different subtotals, and (b) coupons are free
  // to create on Stripe so the simplicity wins. The coupon is single-use
  // (`max_redemptions: 1`) so it can't be reused outside this session.
  let discountStripeArg: Stripe.Checkout.SessionCreateParams["discounts"] | undefined;
  if (safeDiscountCents > 0) {
    const coupon = await callStripe(
      () =>
        client.coupons.create({
          amount_off: safeDiscountCents,
          currency: "usd",
          duration: "once",
          max_redemptions: 1,
          name: args.discountLabel ?? "Discount",
        }, stripeOpts),
      "stripe_coupon_create_failed"
    );
    discountStripeArg = [{ coupon: coupon.id }];
  }

  const session = await callStripe(() => client.checkout.sessions.create({
    mode: "payment",
    customer_email: args.parentEmail,
    billing_address_collection: "required",
    automatic_tax: { enabled: automaticTax },
    success_url: args.successUrl,
    cancel_url: args.cancelUrl,
    metadata: {
      ...args.metadata,
      ...(safeDiscountCents > 0 ? { discountCents: String(safeDiscountCents) } : {}),
    },
    ...(discountStripeArg ? { discounts: discountStripeArg } : {}),
    // Stripe collapses the coupon line behind a small arrow on the order
    // summary, so a discount is easy to miss. Say it out loud next to the
    // Pay button too.
    ...(safeDiscountCents > 0
      ? {
          custom_text: {
            submit: {
              message: `You're saving ${formatCurrency(safeDiscountCents)} with ${args.discountLabel ?? "your discount"} — already applied to your total.`,
            },
          },
        }
      : {}),
    ...(args.expiresAt ? { expires_at: args.expiresAt } : {}),
    line_items: args.lineItems.map((item) => ({
      quantity: 1,
      price_data: {
        currency: "usd",
        // Optional Stripe tax code for what is actually sold (prepared food).
        // Without one, Stripe Tax uses the account's preset product category,
        // which is currently a SaaS category and zeroes out sales tax. Set
        // STRIPE_FOOD_TAX_CODE to a code verified against `stripe tax_codes
        // list` (an invalid code makes Stripe reject the whole checkout, so
        // it is never hardcoded). It goes on product_data, NOT price_data.
        product_data: {
          name: item.name,
          description: item.description,
          ...(foodTaxCode ? { tax_code: foodTaxCode } : {}),
        },
        unit_amount: item.amountCents,
      },
    })),
  }, stripeOpts), "stripe_checkout_session_create_failed");

  if (connectedAccount) await recordChargeAccount(args.metadata, connectedAccount);
  return session;
}

/**
 * Remember which connected account an order / weekly batch is charged on,
 * so later refunds and lookups reach it even if the restaurant disconnects
 * or switches Stripe accounts. Failure here must not block checkout: the
 * lookups fall back to the restaurant's current account.
 */
async function recordChargeAccount(metadata: Record<string, string>, stripeAccountId: string) {
  try {
    if (metadata.orderId) {
      await prisma.order.updateMany({ where: { id: metadata.orderId }, data: { stripeAccountId } });
    } else if (metadata.batchId) {
      await prisma.weeklyCheckoutBatch.updateMany({ where: { id: metadata.batchId }, data: { stripeAccountId } });
    }
  } catch (err) {
    logException(err, "stripe_charge_account_record_failed");
  }
}

export async function createStripeCheckoutSession(args: OrderCheckoutArgs) {
  return createSession({
    parentEmail: args.parentEmail,
    successUrl: args.successUrl ?? `${env.APP_BASE_URL}/checkout/success?order=${args.orderId}&session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: args.cancelUrl ?? `${env.APP_BASE_URL}/order?cancelled=1`,
    metadata: {
      checkoutType: "order",
      orderId: args.orderId,
      orderNumber: args.orderNumber,
    },
    lineItems: args.lineItems,
    stripeAccountId: args.stripeAccountId,
    discountCents: args.discountCents,
    discountLabel: args.discountLabel,
    expiresAt: args.expiresAt,
  });
}

export async function createWeeklyStripeCheckoutSession(args: WeeklyBatchCheckoutArgs) {
  return createSession({
    parentEmail: args.parentEmail,
    successUrl: args.successUrl ?? `${env.APP_BASE_URL}/checkout/success?batch=${args.batchId}&session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: args.cancelUrl ?? `${env.APP_BASE_URL}/account?cancelled=1`,
    metadata: {
      checkoutType: "weekly_batch",
      batchId: args.batchId,
    },
    lineItems: args.lineItems,
    stripeAccountId: args.stripeAccountId,
    discountCents: args.discountCents,
    discountLabel: args.discountLabel,
  });
}

type OrderEditCheckoutArgs = {
  orderId: string;
  orderNumber: string;
  parentEmail: string;
  deltaCents: number;
  newTotalCents: number;
  /** Serialized JSON of the pending item state — stored in session metadata
   *  and applied to OrderItem rows by the webhook on payment confirmation. */
  newItemsJson: string;
  stripeAccountId?: string | null;
  /** Unix timestamp (seconds) — Stripe session expires at this time.
   *  Set to min(cutoffAt, now+24h-60s) so the session cannot be completed
   *  after the delivery cutoff. Must be ≥ 30 minutes in the future. */
  expiresAt: number;
  /** Where to redirect after successful payment. */
  successUrl?: string;
  /** Where to redirect if customer cancels. */
  cancelUrl?: string;
};

/**
 * Create a Stripe Checkout session for the delta amount of an order
 * increase-edit. Reuses the same Connect-aware session logic as the
 * original order checkout — a direct charge on the same connected account.
 *
 * The session's metadata carries checkoutType="order_edit_increase" so
 * the webhook handler can distinguish it from a new-order session.
 *
 * IMPORTANT: expires_at is mandatory here (unlike new-order sessions)
 * because the session must not outlive the delivery cutoff.
 */
export async function createOrderEditCheckoutSession(args: OrderEditCheckoutArgs) {
  return createSession({
    parentEmail: args.parentEmail,
    successUrl: args.successUrl ?? `${env.APP_BASE_URL}/account/orders/${args.orderId}?edit_paid=1`,
    cancelUrl: args.cancelUrl ?? `${env.APP_BASE_URL}/account/orders/${args.orderId}?edit_cancelled=1`,
    metadata: {
      checkoutType: "order_edit_increase",
      orderId: args.orderId,
      orderNumber: args.orderNumber,
      newTotalCents: String(args.newTotalCents),
      newItemsJson: args.newItemsJson,
    },
    lineItems: [
      {
        name: `Order update — ${args.orderNumber}`,
        description: "Add-ons for your existing order",
        amountCents: args.deltaCents,
      },
    ],
    stripeAccountId: args.stripeAccountId,
    expiresAt: args.expiresAt,
  });
}