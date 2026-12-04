-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PurchaseStatus" ADD VALUE 'REFUNDED';
ALTER TYPE "PurchaseStatus" ADD VALUE 'DISPUTED';

-- AlterEnum
ALTER TYPE "WalletTransactionType" ADD VALUE 'PURCHASE_REVERSAL';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "suspended_at" TIMESTAMPTZ(3),
ADD COLUMN     "suspended_reason" VARCHAR(200);

-- CreateIndex
CREATE INDEX "purchases_stripe_payment_intent_id_idx" ON "purchases"("stripe_payment_intent_id");

-- A completed purchase may still be reversed once (refund or chargeback); every
-- other finished purchase stays final. Order details never change.
CREATE OR REPLACE FUNCTION guard_purchase_update() RETURNS trigger AS $$
BEGIN
  IF OLD."status" <> 'PENDING'
     AND NOT (OLD."status" = 'COMPLETED' AND NEW."status"::text IN ('REFUNDED', 'DISPUTED')) THEN
    RAISE EXCEPTION 'purchase % is final (%)', OLD."id", OLD."status" USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."user_id" <> OLD."user_id" OR NEW."pack_id" <> OLD."pack_id" OR NEW."credits" <> OLD."credits"
     OR NEW."price_cents" <> OLD."price_cents" OR NEW."currency" <> OLD."currency" THEN
    RAISE EXCEPTION 'purchase % order details are immutable', OLD."id" USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
