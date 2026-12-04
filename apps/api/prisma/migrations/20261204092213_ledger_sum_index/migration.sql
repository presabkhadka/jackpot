-- CreateIndex
CREATE INDEX "wallet_transactions_wallet_id_amount_idx" ON "wallet_transactions"("wallet_id", "amount");
