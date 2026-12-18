/**
 * GET /pay/:orderId — short, shareable payment link.
 *
 * Stripe's Checkout URLs are ~400 characters and look awful in a text
 * message. This short URL looks up the order's live Checkout session and
 * redirects to it. The order id is an unguessable cuid, and the link only
 * ever leads to the Stripe page for that one order's open balance.
 *
 *  - open edit-increase session on the order → that session
 *  - unpaid "payment link" order             → its checkout session
 *  - already paid / expired                  → friendly redirect
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { stripe } from "@/lib/payments/stripe";
import { logException } from "@/lib/log";
import { retrieveCheckoutSession } from "@/lib/payments/connected";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const home = new URL("/", request.url);

  try {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        status: true,
        checkoutSessionId: true,
        pendingEditCheckoutSession: true,
        payment: { select: { provider: true } },
      },
    });
    if (!order || !stripe) return NextResponse.redirect(home);

    const sessionId =
      order.pendingEditCheckoutSession ??
      (order.status === "PENDING" && order.payment?.provider === "stripe_checkout_link"
        ? order.checkoutSessionId
        : null);
    if (!sessionId) {
      // Nothing owed (already paid) — send them to their orders.
      return NextResponse.redirect(new URL("/account", request.url));
    }

    const session = await retrieveCheckoutSession(sessionId);
    if (session.status === "open" && session.url) return NextResponse.redirect(session.url);
    return NextResponse.redirect(new URL("/account", request.url));
  } catch (err) {
    logException(err, "short_pay_link_failed", { orderId });
    return NextResponse.redirect(home);
  }
}
