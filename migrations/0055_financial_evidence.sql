ALTER TABLE payment_topups ADD COLUMN IF NOT EXISTS reported_fee_kobo integer CHECK (reported_fee_kobo >= 0);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS supplier_refund_observed_at timestamptz;
