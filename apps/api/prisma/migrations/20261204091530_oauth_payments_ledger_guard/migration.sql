-- CreateEnum
CREATE TYPE "OAuthProvider" AS ENUM ('GOOGLE');

-- CreateEnum
CREATE TYPE "PurchaseStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED', 'EXPIRED');

-- AlterEnum
ALTER TYPE "WalletTransactionType" ADD VALUE 'PURCHASE';

-- AlterTable
ALTER TABLE "users" ALTER COLUMN "password_hash" DROP NOT NULL;

-- CreateTable
CREATE TABLE "oauth_accounts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" "OAuthProvider" NOT NULL,
    "provider_account_id" VARCHAR(255) NOT NULL,
    "email" VARCHAR(254),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchases" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "pack_id" VARCHAR(64) NOT NULL,
    "credits" BIGINT NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "status" "PurchaseStatus" NOT NULL DEFAULT 'PENDING',
    "stripe_session_id" VARCHAR(255),
    "stripe_payment_intent_id" VARCHAR(255),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "purchases_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "oauth_accounts_user_id_idx" ON "oauth_accounts"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "oauth_accounts_provider_provider_account_id_key" ON "oauth_accounts"("provider", "provider_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchases_stripe_session_id_key" ON "purchases"("stripe_session_id");

-- CreateIndex
CREATE INDEX "purchases_user_id_id_idx" ON "purchases"("user_id", "id" DESC);

-- AddForeignKey
ALTER TABLE "oauth_accounts" ADD CONSTRAINT "oauth_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written constraints (not expressible in schema.prisma)
-- ---------------------------------------------------------------------------

ALTER TABLE "purchases" ADD CONSTRAINT "purchases_credits_positive" CHECK ("credits" > 0);
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_price_positive" CHECK ("price_cents" > 0);
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_currency_iso" CHECK ("currency" ~ '^[a-z]{3}$');
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_completed_at_matches_status"
  CHECK (("status" = 'COMPLETED') = ("completed_at" IS NOT NULL));

-- A purchase is an order record: never deleted, and once it leaves PENDING it is final.
-- While PENDING only the status and the Stripe references may change; what was
-- bought (pack, credits, price) is fixed at order time.
CREATE OR REPLACE FUNCTION guard_purchase_update() RETURNS trigger AS $$
BEGIN
  IF OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'purchase % is final (%)', OLD."id", OLD."status" USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."user_id" <> OLD."user_id" OR NEW."pack_id" <> OLD."pack_id" OR NEW."credits" <> OLD."credits"
     OR NEW."price_cents" <> OLD."price_cents" OR NEW."currency" <> OLD."currency" THEN
    RAISE EXCEPTION 'purchase % order details are immutable', OLD."id" USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER purchases_guard_update
  BEFORE UPDATE ON "purchases"
  FOR EACH ROW EXECUTE FUNCTION guard_purchase_update();

CREATE TRIGGER purchases_no_delete
  BEFORE DELETE ON "purchases"
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

-- Ledger guard: at COMMIT, every wallet touched by the transaction must have
-- balance = SUM(its ledger rows). Credits can't be created or removed by any
-- code path (or by hand-written SQL) without an immutable ledger entry, and a
-- ledger entry can't be added without the matching balance change.
CREATE INDEX "wallet_transactions_wallet_id_amount_idx" ON "wallet_transactions" ("wallet_id") INCLUDE ("amount");

CREATE OR REPLACE FUNCTION assert_wallet_matches_ledger() RETURNS trigger AS $$
DECLARE
  target UUID;
  current_balance BIGINT;
  ledger_total BIGINT;
BEGIN
  IF TG_TABLE_NAME = 'wallets' THEN
    target := NEW."id";
  ELSE
    target := NEW."wallet_id";
  END IF;
  SELECT "balance" INTO current_balance FROM "wallets" WHERE "id" = target;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT COALESCE(SUM("amount"), 0) INTO ledger_total FROM "wallet_transactions" WHERE "wallet_id" = target;
  IF current_balance <> ledger_total THEN
    RAISE EXCEPTION 'wallet % balance % does not match its ledger total %', target, current_balance, ledger_total
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER wallets_match_ledger
  AFTER INSERT OR UPDATE ON "wallets"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_wallet_matches_ledger();

CREATE CONSTRAINT TRIGGER wallet_transactions_match_wallet
  AFTER INSERT ON "wallet_transactions"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_wallet_matches_ledger();
