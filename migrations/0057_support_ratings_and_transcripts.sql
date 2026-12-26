-- Support chat transcript delivery and 1-5 star customer satisfaction ratings
--
-- Adds:
--  - rating: customer satisfaction review score (1-5 integer)
--  - feedback: optional feedback or review notes from the customer
--  - transcript_sent_at: timestamp when chat transcript was delivered to user email
--
-- Additive and idempotent.

ALTER TABLE "support_tickets" ADD COLUMN IF NOT EXISTS "rating" integer;
ALTER TABLE "support_tickets" ADD COLUMN IF NOT EXISTS "feedback" text;
ALTER TABLE "support_tickets" ADD COLUMN IF NOT EXISTS "transcript_sent_at" timestamp with time zone;

COMMENT ON COLUMN "support_tickets"."rating" IS
  'Customer satisfaction review score: 1 to 5 stars.';
COMMENT ON COLUMN "support_tickets"."feedback" IS
  'Optional customer review comments after support resolution.';
COMMENT ON COLUMN "support_tickets"."transcript_sent_at" IS
  'Timestamp when the support chat transcript was emailed to the customer.';
