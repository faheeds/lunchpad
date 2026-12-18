-- Direct charges: per-restaurant opt-in to Stripe Tax on its connected account.
ALTER TABLE "Restaurant" ADD COLUMN "stripeTaxEnabled" BOOLEAN NOT NULL DEFAULT false;

-- Direct charges: remember which connected account each order / weekly batch
-- was charged on, so refunds work after a restaurant changes Stripe accounts.
ALTER TABLE "Order" ADD COLUMN "stripeAccountId" TEXT;
ALTER TABLE "WeeklyCheckoutBatch" ADD COLUMN "stripeAccountId" TEXT;
