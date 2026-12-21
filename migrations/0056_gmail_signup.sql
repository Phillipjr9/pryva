-- Signup only: never rewrite existing login identifiers or merge legacy users.
CREATE OR REPLACE FUNCTION public.gmail_signup_key(address text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT CASE WHEN lower(split_part(address, '@', 2)) IN ('gmail.com','googlemail.com')
    THEN replace(split_part(lower(split_part(address, '@', 1)), '+', 1), '.', '') END
$$;
CREATE INDEX IF NOT EXISTS users_gmail_signup_idx ON users (public.gmail_signup_key(email));

CREATE OR REPLACE FUNCTION public.guard_gmail_signup() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE mailbox text := public.gmail_signup_key(NEW.email);
BEGIN
  IF mailbox IS NULL THEN RETURN NEW; END IF;
  -- Serialize competing password and OAuth inserts. A non-unique index allows
  -- historical aliases to coexist without permitting a new registration.
  PERFORM pg_advisory_xact_lock(56101, hashtext(mailbox));
  IF mailbox = '' OR EXISTS (SELECT 1 FROM public.users WHERE public.gmail_signup_key(email) = mailbox) THEN
    RAISE EXCEPTION 'Mailbox already registered' USING ERRCODE = '23505', CONSTRAINT = 'gmail_signup_conflict';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_gmail_signup ON users;
CREATE TRIGGER guard_gmail_signup BEFORE INSERT ON users FOR EACH ROW EXECUTE FUNCTION public.guard_gmail_signup();
