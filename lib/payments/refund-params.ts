import type Stripe from "stripe";
import { stripe } from "@/lib/payments/stripe";
import { logWarn } from "@/lib/log";
import {
  onOrderAccount,
  stripeAccountForPaymentIntent,
  type StripeAccountId,
} from "@/lib/payments/connected";

/**
 * Create a Stripe refund on whichever account holds the charge.
 *
 * - Direct charges (current): the charge lives on the restaurant's connected
 *   account, so the refund is created there and comes out of the
 *   restaurant's Stripe balance. No transfer to reverse, no application fee.
 * - Destination charges (orders paid before the switch): the charge lives on
 *   the platform account. The refund reverses the Connect transfer
 *   (reverse_transfer) so it is pulled back from the restaurant instead of
 *   costing F5H the full amount. The application fee is kept.
 * - Platform-only charges (restaurant never connected Stripe): refunded on
 *   the platform account as before.
 *
 * `stripeAccountId` is the restaurant's connected account when the caller
 * knows it (e.g. `event.account` in a Connect webhook). When it is omitted
 * the account is looked up from the order or weekly batch that owns the
 * PaymentIntent.
 */
export async function createRefund(
  params: Stripe.RefundCreateParams,
  options?: Stripe.RequestOptions & { stripeAccountId?: StripeAccountId },
): Promise<Stripe.Refund> {
  if (!stripe) throw new Error("Stripe is not configured.");
  const client = stripe;

  const { stripeAccountId: hint, ...requestOptions } = options ?? {};
  const paymentIntentId = typeof params.payment_intent === "string" ? params.payment_intent : null;

  const account =
    hint !== undefined
      ? hint
      : paymentIntentId
        ? await stripeAccountForPaymentIntent(paymentIntentId)
        : null;

  return onOrderAccount(
    account,
    async (opts) => {
      const finalParams: Stripe.RefundCreateParams = { ...params };
      const onConnectedAccount = Boolean(opts?.stripeAccount);

      // Only a platform-side destination charge has a transfer to reverse.
      if (!onConnectedAccount && paymentIntentId && finalParams.reverse_transfer === undefined) {
        try {
          const intent = await client.paymentIntents.retrieve(paymentIntentId);
          if (intent.transfer_data?.destination) {
            finalParams.reverse_transfer = true;
          }
        } catch (err) {
          // Never block a customer's refund on this lookup, but make it visible.
          logWarn("refund_transfer_lookup_failed", {
            paymentIntentId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      return client.refunds.create(finalParams, opts);
    },
    "refund_create",
    Object.keys(requestOptions).length ? requestOptions : undefined,
  );
}
