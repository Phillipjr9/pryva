BEGIN;
ALTER TABLE wallet_email_outbox ADD COLUMN IF NOT EXISTS reminder_expiry timestamptz;
ALTER TABLE wallet_email_outbox DROP CONSTRAINT IF EXISTS wallet_email_outbox_event_check;
ALTER TABLE wallet_email_outbox ADD CONSTRAINT wallet_email_outbox_event_check CHECK (
  (event_kind = 'wallet' AND wallet_transaction_id IS NOT NULL AND withdrawal_id IS NULL AND order_id IS NULL AND bank_account_id IS NULL AND support_ticket_id IS NULL AND support_message_id IS NULL AND passkey_row_id IS NULL)
  OR (event_kind IN ('withdrawal_processing', 'withdrawal_completed', 'withdrawal_rejected', 'withdrawal_failed') AND withdrawal_id IS NOT NULL AND wallet_transaction_id IS NULL AND order_id IS NULL AND bank_account_id IS NULL AND support_ticket_id IS NULL AND support_message_id IS NULL AND passkey_row_id IS NULL)
  OR (event_kind IN ('purchase_completed', 'esim_delivery', 'number_code', 'expiry_3d', 'expiry_1d') AND order_id IS NOT NULL AND wallet_transaction_id IS NULL AND withdrawal_id IS NULL AND bank_account_id IS NULL AND support_ticket_id IS NULL AND support_message_id IS NULL AND passkey_row_id IS NULL)
  OR (event_kind IN ('first_purchase', 'purchase_recorded') AND wallet_transaction_id IS NOT NULL AND withdrawal_id IS NULL AND order_id IS NULL AND bank_account_id IS NULL AND support_ticket_id IS NULL AND support_message_id IS NULL AND passkey_row_id IS NULL)
  OR (event_kind = 'bank_linked' AND bank_account_id IS NOT NULL AND wallet_transaction_id IS NULL AND withdrawal_id IS NULL AND order_id IS NULL AND support_ticket_id IS NULL AND support_message_id IS NULL AND passkey_row_id IS NULL)
  OR (event_kind = 'password_changed' AND wallet_transaction_id IS NULL AND withdrawal_id IS NULL AND order_id IS NULL AND bank_account_id IS NULL AND support_ticket_id IS NULL AND support_message_id IS NULL AND passkey_row_id IS NULL)
  OR (event_kind = 'support_reply' AND support_ticket_id IS NOT NULL AND support_message_id IS NOT NULL AND wallet_transaction_id IS NULL AND withdrawal_id IS NULL AND order_id IS NULL AND bank_account_id IS NULL AND passkey_row_id IS NULL)
  OR (event_kind IN ('passkey_added', 'passkey_removed') AND passkey_row_id IS NOT NULL AND wallet_transaction_id IS NULL AND withdrawal_id IS NULL AND order_id IS NULL AND bank_account_id IS NULL AND support_ticket_id IS NULL AND support_message_id IS NULL)
);

ALTER TABLE wallet_email_outbox DROP CONSTRAINT IF EXISTS wallet_email_expiry_check;
ALTER TABLE wallet_email_outbox ADD CONSTRAINT wallet_email_expiry_check CHECK (
  (event_kind IN ('expiry_3d','expiry_1d')) = (reminder_expiry IS NOT NULL)
);
DROP INDEX IF EXISTS wallet_email_outbox_order_event_idx;
CREATE UNIQUE INDEX wallet_email_outbox_order_event_idx ON wallet_email_outbox(order_id,event_kind)
  WHERE event_kind NOT IN ('number_code','expiry_3d','expiry_1d');
CREATE UNIQUE INDEX IF NOT EXISTS wallet_email_expiry_idx ON wallet_email_outbox(order_id,event_kind,reminder_expiry)
  WHERE reminder_expiry IS NOT NULL;
COMMIT;
