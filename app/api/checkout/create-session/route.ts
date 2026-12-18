import { NextResponse } from "next/server";
import { orderFormSchema } from "@/lib/validation/order";
import { createPendingOrder } from "@/lib/orders";
import { createStripeCheckoutSession } from "@/lib/payments/checkout";
import { prisma } from "@/lib/db";
import { stripe } from "@/lib/payments/stripe";
import { auth } from "@/lib/auth";
import { getRequestBaseUrl } from "@/lib/request-base-url";
import { logInfo, logWarn, logException } from "@/lib/log";
import { formatApiError } from "@/lib/format-api-error";
import { PARENT_CHECKOUT_TTL_SECONDS, resolveDuplicatePendingOrder } from "@/lib/pending-orders";

export async function POST(request: Request) {
  try {
    const authSession = await auth();
    const body = await request.json();
    const parsed = orderFormSchema.parse(body);

    logInfo("order_checkout_session_started", {
      deliveryDateId: parsed.deliveryDateId,
    });

    // Check if the restaurant has completed Stripe onboarding before allowing orders
    const deliveryDate = await prisma.deliveryDate.findUnique({
      where: { id: parsed.deliveryDateId },
      include: { school: { select: { restaurantId: true } } },
    });
    if (!deliveryDate) {
      logWarn("order_delivery_date_not_found", {
        deliveryDateId: parsed.deliveryDateId,
      });
      return NextResponse.json(
        { error: "Delivery date not found." },
        { status: 400 }
      );
    }

    const restaurant = await prisma.restaurant.findUnique({
      where: { id: deliveryDate.school.restaurantId },
      select: { stripeOnboardingComplete: true },
    });
    if (!restaurant?.stripeOnboardingComplete) {
      logWarn("order_restaurant_stripe_not_onboarded", {
        restaurantId: deliveryDate.school.restaurantId,
      });
      return NextResponse.json(
        { error: "This operator isn't accepting payments yet." },
        { status: 503 }
      );
    }

    // If this parent already has a PENDING order for the same student and
    // date, settle it against Stripe rather than blocking: an abandoned
    // checkout is cancelled so they can start over, a paid one is reported.
    const parentUserId =
      authSession?.user?.role === "PARENT" ? authSession.user.parentUserId : undefined;
    if (parentUserId) {
      const dup = await resolveDuplicatePendingOrder({
        parentUserId,
        deliveryDateId: parsed.deliveryDateId,
        studentName: parsed.studentName,
      });
      if (!dup.ok) {
        logWarn("order_duplicate_pending", {
          parentUserId,
          deliveryDateId: parsed.deliveryDateId,
          reason: dup.reason,
        });
        return NextResponse.json(
          { error: dup.message },
          { status: dup.reason === "already_paid" ? 409 : 429 }
        );
      }
    }

    const provisionalOrder = await createPendingOrder(
      parsed,
      undefined,
      authSession?.user?.role === "PARENT" ? authSession.user.parentUserId : undefined
    );

    logInfo("order_pending_created", {
      restaurantId: provisionalOrder.restaurantId,
      orderId: provisionalOrder.id,
      orderNumber: provisionalOrder.orderNumber,
      deliveryDateId: parsed.deliveryDateId,
      amountCents: provisionalOrder.totalCents,
    });

    if (!stripe) {
      logWarn("order_stripe_not_configured", {
        restaurantId: provisionalOrder.restaurantId,
      });
      return NextResponse.json(
        { error: "Stripe is not configured. Add STRIPE_SECRET_KEY before testing checkout." },
        { status: 500 }
      );
    }

    // Look up the restaurant's Stripe Connect account so payments are routed
    // directly to the restaurant as a direct charge on its own account.
    const restaurantStripe = await prisma.restaurant.findUnique({
      where: { id: provisionalOrder.restaurantId },
      select: { stripeAccountId: true, stripeOnboardingComplete: true },
    });
    const stripeAccountId =
      restaurantStripe?.stripeOnboardingComplete && restaurantStripe.stripeAccountId
        ? restaurantStripe.stripeAccountId
        : null;

    // If createPendingOrder applied a discount, surface it on the Stripe
    // Checkout page as a proper coupon line so the customer sees what's
    // happening (and Stripe's receipt itemizes it correctly too).
    // We look up the redemption to grab the display name — same one the
    // operator set in the admin builder.
    const redemption = provisionalOrder.discountCents > 0
      ? await prisma.discountRedemption.findUnique({
          where: { orderId: provisionalOrder.id },
          include: { discount: { select: { name: true } } },
        })
      : null;

    // Build success/cancel URLs from the request's actual host so customers
    // come back to the same tenant subdomain (or custom domain) after Stripe
    // Checkout instead of getting bounced to the apex.
    const baseUrl = await getRequestBaseUrl(request);
    const session = await createStripeCheckoutSession({
      orderId: provisionalOrder.id,
      orderNumber: provisionalOrder.orderNumber,
      parentEmail: provisionalOrder.parentEmail,
      stripeAccountId,
      successUrl: `${baseUrl}/checkout/success?order=${provisionalOrder.id}&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${baseUrl}/order?cancelled=1`,
      lineItems: provisionalOrder.items.map((item) => ({
        name: `School lunch preorder: ${item.itemNameSnapshot}`,
        description: `Order ${provisionalOrder.orderNumber}`,
        amountCents: item.lineTotalCents,
      })),
      discountCents: provisionalOrder.discountCents,
      discountLabel: redemption?.discount.name,
      expiresAt: Math.floor(Date.now() / 1000) + PARENT_CHECKOUT_TTL_SECONDS,
    });

    await prisma.order.update({
      where: { id: provisionalOrder.id },
      data: {
        checkoutSessionId: session.id,
        payment: {
          update: {
            providerSessionId: session.id
          }
        }
      }
    });

    logInfo("order_checkout_session_created", {
      restaurantId: provisionalOrder.restaurantId,
      orderId: provisionalOrder.id,
      sessionId: session.id,
    });

    return NextResponse.json({ checkoutUrl: session.url });
  } catch (error) {
    logException(error, "order_checkout_session_creation_failed");
    const message = formatApiError(error, "Unable to create checkout session.");
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
