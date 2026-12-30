-- Marketplace Web Push subscriptions and server-side order-event dispatch.
-- Configure the two Vault secrets documented in docs/MARKETPLACE.md before use.

CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE TABLE IF NOT EXISTS public.marketplace_push_subscriptions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint   text NOT NULL UNIQUE,
  p256dh     text NOT NULL,
  auth       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mkt_push_subscriptions_user
  ON public.marketplace_push_subscriptions(user_id);

ALTER TABLE public.marketplace_push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own marketplace push subscriptions"
  ON public.marketplace_push_subscriptions;
CREATE POLICY "Users manage own marketplace push subscriptions"
  ON public.marketplace_push_subscriptions
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.marketplace_register_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(p_endpoint, '') = ''
     OR COALESCE(p_p256dh, '') = '' OR COALESCE(p_auth, '') = '' THEN
    RAISE EXCEPTION 'A signed-in user and valid push subscription are required';
  END IF;

  INSERT INTO public.marketplace_push_subscriptions (user_id, endpoint, p256dh, auth, updated_at)
  VALUES (auth.uid(), p_endpoint, p_p256dh, p_auth, now())
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id = EXCLUDED.user_id,
        p256dh = EXCLUDED.p256dh,
        auth = EXCLUDED.auth,
        updated_at = now();
END;
$function$;

REVOKE ALL ON FUNCTION public.marketplace_register_push_subscription(text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marketplace_register_push_subscription(text, text, text)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.marketplace_dispatch_push_for_order_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_supabase_url text;
  v_service_role_key text;
BEGIN
  SELECT decrypted_secret INTO v_supabase_url
  FROM vault.decrypted_secrets
  WHERE name = 'marketplace_push_supabase_url'
  LIMIT 1;

  SELECT decrypted_secret INTO v_service_role_key
  FROM vault.decrypted_secrets
  WHERE name = 'marketplace_push_service_role_key'
  LIMIT 1;

  IF COALESCE(v_supabase_url, '') = '' OR COALESCE(v_service_role_key, '') = '' THEN
    RAISE WARNING 'Marketplace push secrets are missing from Vault; order event % was not pushed', NEW.id;
    RETURN NEW;
  END IF;

  BEGIN
    PERFORM net.http_post(
      url := rtrim(v_supabase_url, '/') || '/functions/v1/marketplace-push-notification',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || v_service_role_key,
        'apikey', v_service_role_key
      ),
      body := jsonb_build_object('eventId', NEW.id),
      timeout_milliseconds := 5000
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Could not queue marketplace push for order event %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.marketplace_dispatch_push_for_order_event() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_marketplace_dispatch_push_for_order_event
  ON public.marketplace_order_events;
CREATE TRIGGER trg_marketplace_dispatch_push_for_order_event
  AFTER INSERT ON public.marketplace_order_events
  FOR EACH ROW
  EXECUTE FUNCTION public.marketplace_dispatch_push_for_order_event();
