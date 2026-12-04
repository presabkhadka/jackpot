-- A refunded or disputed purchase may have been completed first (credits granted,
-- then taken back), so it keeps its completed_at. COMPLETED always has one;
-- PENDING, FAILED and EXPIRED never do.
ALTER TABLE "purchases" DROP CONSTRAINT "purchases_completed_at_matches_status";
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_completed_at_matches_status"
  CHECK (
    ("status" = 'COMPLETED' AND "completed_at" IS NOT NULL)
    OR ("status" IN ('REFUNDED', 'DISPUTED'))
    OR ("status" IN ('PENDING', 'FAILED', 'EXPIRED') AND "completed_at" IS NULL)
  );
