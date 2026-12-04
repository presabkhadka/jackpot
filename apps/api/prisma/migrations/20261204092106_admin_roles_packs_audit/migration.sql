-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('PLAYER', 'ADMIN');

-- DropIndex (replaced by a Prisma-managed composite index in the next migration)
DROP INDEX "wallet_transactions_wallet_id_amount_idx";

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "role" "UserRole" NOT NULL DEFAULT 'PLAYER';

-- CreateTable
CREATE TABLE "credit_packs" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(64) NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "credits" BIGINT NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'usd',
    "badge" VARCHAR(30),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "credit_packs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_audit_log" (
    "id" UUID NOT NULL,
    "admin_id" UUID NOT NULL,
    "action" VARCHAR(64) NOT NULL,
    "entity_type" VARCHAR(40) NOT NULL,
    "entity_id" VARCHAR(255),
    "before" JSONB,
    "after" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "credit_packs_slug_key" ON "credit_packs"("slug");

-- CreateIndex
CREATE INDEX "admin_audit_log_created_at_idx" ON "admin_audit_log"("created_at" DESC);

-- AddForeignKey
ALTER TABLE "admin_audit_log" ADD CONSTRAINT "admin_audit_log_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written constraints
-- ---------------------------------------------------------------------------
ALTER TABLE "credit_packs" ADD CONSTRAINT "credit_packs_credits_positive" CHECK ("credits" > 0);
ALTER TABLE "credit_packs" ADD CONSTRAINT "credit_packs_price_positive" CHECK ("price_cents" >= 50);
ALTER TABLE "credit_packs" ADD CONSTRAINT "credit_packs_currency_iso" CHECK ("currency" ~ '^[a-z]{3}$');
ALTER TABLE "credit_packs" ADD CONSTRAINT "credit_packs_slug_format" CHECK ("slug" ~ '^[a-z0-9][a-z0-9-]{0,63}$');

-- Packs are archived, never deleted (purchases refer to them).
CREATE TRIGGER credit_packs_no_delete
  BEFORE DELETE ON "credit_packs"
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

-- The audit log is append-only.
CREATE TRIGGER admin_audit_log_immutable
  BEFORE UPDATE OR DELETE ON "admin_audit_log"
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

-- Default packs (editable in the admin panel). UUIDv7-shaped ids from gen_random_uuid are fine here.
INSERT INTO "credit_packs" ("id", "slug", "name", "credits", "price_cents", "currency", "badge", "sort_order", "updated_at") VALUES
  (gen_random_uuid(), 'starter',     'Starter',     500,  499,  'usd', NULL,         10, now()),
  (gen_random_uuid(), 'player',      'Player',      1200, 999,  'usd', 'Popular',    20, now()),
  (gen_random_uuid(), 'high-roller', 'High Roller', 3000, 1999, 'usd', NULL,         30, now()),
  (gen_random_uuid(), 'vault',       'Vault',       7500, 4999, 'usd', 'Best value', 40, now());
