-- One revision protects the whole switchboard against stale operator edits.
CREATE TABLE IF NOT EXISTS sales_controls (
  id integer PRIMARY KEY CHECK (id = 1),
  paused jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(paused) = 'array'),
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO sales_controls (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE sales_controls ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS feed_checks (
  feed text PRIMARY KEY,
  message text NOT NULL,
  warning boolean NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE feed_checks ENABLE ROW LEVEL SECURITY;

-- The app checks before quoting. Recheck at the irreversible claim boundary in
-- case a pause committed during a slow quote. AFTER INSERT skips conflict replays;
-- never block UPDATEs settling, refunding or delivering an existing purchase.
CREATE OR REPLACE FUNCTION guard_new_order_sales() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  disabled jsonb;
  lane text;
  source_key text;
BEGIN
  SELECT paused INTO STRICT disabled FROM public.sales_controls WHERE id = 1 FOR SHARE;
  lane := CASE
    WHEN NEW.service = 'numbers' THEN CASE WHEN NEW.product_slug LIKE 'rent-%' THEN 'rentals' ELSE 'otp' END
    WHEN NEW.service = 'gift-cards' THEN 'codes'
    WHEN NEW.service = 'subscriptions' AND NEW.product_slug = 'telegram-stars' THEN 'stars'
    WHEN NEW.service = 'subscriptions' AND NEW.product_slug IN ('direct-topup','login-topup') THEN 'topups'
    ELSE NEW.service END;
  source_key := CASE WHEN NEW.service = 'accounts' AND NEW.product_slug ~ '^p[12]:'
    THEN left(NEW.product_slug, 2) ELSE NEW.provider END;
  IF disabled ? lane OR disabled ? ('source:' || source_key) THEN
    RAISE EXCEPTION 'New orders temporarily paused' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS check_new_order_sales ON orders;
CREATE TRIGGER check_new_order_sales AFTER INSERT ON orders
  FOR EACH ROW EXECUTE FUNCTION guard_new_order_sales();
