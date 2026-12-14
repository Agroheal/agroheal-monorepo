-- ==============================================================================
-- UNDO for payment_security_hardening.sql — only if something breaks.
-- ------------------------------------------------------------------------------
-- Puts every function, permission and trigger back exactly as it was before
-- the hardening ran. Touches NO data rows. Safe to re-run.
--
-- WARNING: undoing also RE-OPENS the security holes the hardening closed.
-- ==============================================================================

-- 1. Remove the injected guard blocks (everything between the markers)
DO $$
DECLARE
  r record;
  def text;
  restored text;
BEGIN
  FOR r IN
    SELECT p.oid
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('admin_activate_green_card', 'pay_checkout_with_wallet')
  LOOP
    def := pg_get_functiondef(r.oid);
    IF position('AGROHEAL_GUARD_END' IN def) = 0 THEN
      RAISE NOTICE '%: no guard found, nothing to undo', r.oid::regprocedure;
      CONTINUE;
    END IF;
    restored := regexp_replace(def, '  -- AGROHEAL_GUARD_[A-Z]+_V1.*?-- AGROHEAL_GUARD_END\n', '');
    EXECUTE restored;
    RAISE NOTICE '%: guard removed', r.oid::regprocedure;
  END LOOP;
END $$;

-- 2. Restore the original execute permissions
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig, p.proname
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('pay_checkout_with_split', 'distribute_core_driver_bonuses')
  LOOP
    IF r.proname = 'pay_checkout_with_split' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated, service_role', r.sig);
    ELSE
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
    END IF;
    RAISE NOTICE '%: original permissions restored', r.sig;
  END LOOP;
END $$;

-- 3. Remove the profile protection trigger
DROP TRIGGER IF EXISTS trg_guard_profile_protected_fields ON public.profiles;
DROP FUNCTION IF EXISTS public.guard_profile_protected_fields();
