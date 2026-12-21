-- Serialize new order claims and registrations with the operator's pause.
-- Never block updates to existing accounts, paid orders or wallet transactions.
CREATE OR REPLACE FUNCTION guard_emergency_insert() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE disabled jsonb;
BEGIN
  SELECT paused INTO STRICT disabled FROM public.sales_controls WHERE id = 1 FOR SHARE;
  IF disabled ? TG_ARGV[0] THEN
    RAISE EXCEPTION 'Temporarily paused by operator' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS emergency_order_pause ON orders;
CREATE TRIGGER emergency_order_pause AFTER INSERT ON orders
  FOR EACH ROW EXECUTE FUNCTION guard_emergency_insert('emergency:orders');
DROP TRIGGER IF EXISTS emergency_signup_pause ON users;
CREATE TRIGGER emergency_signup_pause AFTER INSERT ON users
  FOR EACH ROW EXECUTE FUNCTION guard_emergency_insert('emergency:signup');
