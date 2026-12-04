-- CreateIndex
CREATE INDEX "wallet_transactions_created_at_id_idx" ON "wallet_transactions"("created_at" DESC, "id" DESC);
