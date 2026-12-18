-- Direct charges: per-restaurant opt-in to Stripe Tax on its connected account.
ALTER TABLE "Restaurant" ADD COLUMN "stripeTaxEnabled" BOOLEAN NOT NULL DEFAULT false;
