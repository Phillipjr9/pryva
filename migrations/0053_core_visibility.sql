-- Lock the same revision as the admin switch before accepting a new paid order.
-- No updates to existing orders, settlements, delivery or refunds are blocked.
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
  IF disabled ? ('hide:' || CASE lane
      WHEN 'otp' THEN 'verification' WHEN 'rentals' THEN 'numbers'
      WHEN 'accounts' THEN 'accounts' WHEN 'social' THEN 'social'
      WHEN 'proxies' THEN 'proxies' WHEN 'esim' THEN 'esim'
      WHEN 'stars' THEN 'stars' ELSE '' END)
    OR disabled ? lane OR disabled ? ('source:' || source_key) THEN
    RAISE EXCEPTION 'New orders temporarily paused' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
