-- Future events only. Targets are internal IDs, never URLs or delivery data.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_id uuid;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS event_key varchar(120);
CREATE UNIQUE INDEX IF NOT EXISTS notifications_event_idx ON notifications(user_id, event_key);

CREATE OR REPLACE FUNCTION public.notify_order_delivery() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  kind text;
  heading text;
  event_id text;
BEGIN
  IF NEW.refunded_at IS NOT NULL OR NEW.status IN ('refunded','cancelled','expired') THEN RETURN NEW; END IF;
  IF NEW.service IN ('numbers','email-otp') AND NEW.status IN ('active','delivered')
    AND NEW.expires_at > now() AND NEW.otp_code ~ '[^[:space:]]'
    AND (TG_OP = 'INSERT' OR NEW.otp_code IS DISTINCT FROM OLD.otp_code) THEN
    kind := 'order_code'; heading := 'Verification code received';
    -- Order updates serialize on the row. A later rental message may have a different code.
    IF NEW.duration LIKE 'Rent%' THEN event_id := gen_random_uuid()::text; END IF;
  ELSIF NEW.status IN ('review','action_required') AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status) THEN
    kind := 'order_attention'; heading := 'Check your order for updates';
  ELSIF NEW.service = 'esim' AND NEW.status IN ('active','delivered','completed') AND
    (nullif(NEW.esim_activation_code,'') IS NOT NULL OR nullif(NEW.esim_install_url,'') IS NOT NULL) THEN
    kind := 'order_delivery'; heading := 'Your eSIM installation details are ready';
  ELSIF NEW.service NOT IN ('numbers','email-otp','esim') AND NEW.status IN ('delivered','completed')
    AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status) THEN
    kind := 'order_delivery'; heading := CASE NEW.service WHEN 'accounts' THEN 'Your account order was delivered'
      WHEN 'social' THEN 'Your social media order is complete' ELSE 'Your order was delivered' END;
  ELSIF NEW.service = 'proxies' AND NEW.status = 'active' AND (TG_OP = 'INSERT' OR OLD.status <> 'active') THEN
    kind := 'order_delivery'; heading := 'Your proxy order is active';
  ELSE RETURN NEW; END IF;
  INSERT INTO notifications(user_id, target_id, event_key, type, title, message)
    VALUES(NEW.user_id, NEW.id, kind || ':' || coalesce(event_id, NEW.id::text), kind, heading, 'Open your order to see the details.')
    ON CONFLICT (user_id,event_key) DO NOTHING;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS notify_order_delivery ON orders;
CREATE TRIGGER notify_order_delivery AFTER INSERT OR UPDATE OF status,otp_code,esim_activation_code,esim_install_url ON orders
  FOR EACH ROW EXECUTE FUNCTION public.notify_order_delivery();

CREATE OR REPLACE FUNCTION public.notify_wallet_refund() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO notifications(user_id,target_id,event_key,type,title,message)
    VALUES(NEW.user_id,(SELECT id FROM orders WHERE id=NEW.order_id AND user_id=NEW.user_id),
      'refund:' || NEW.id::text,'order_refund','Refund credited','Your refund has been added to your wallet.')
    ON CONFLICT (user_id,event_key) DO NOTHING;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS notify_wallet_refund ON wallet_transactions;
CREATE TRIGGER notify_wallet_refund AFTER INSERT ON wallet_transactions FOR EACH ROW
  WHEN (NEW.type='refund' AND NEW.amount > 0) EXECUTE FUNCTION public.notify_wallet_refund();
