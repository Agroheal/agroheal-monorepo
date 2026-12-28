-- ==============================================================================
-- Migration: Admin-editable Core Driver Growth Pool fees
-- ------------------------------------------------------------------------------
-- Run AFTER add_core_driver_growth_pool.sql. Idempotent and additive.
--
-- Makes the per-activation Core Driver fee admin-editable in one place:
-- `system_configs.core_driver_fees` ({ participants: [...] }). The payout RPC
-- `distribute_core_driver_bonuses` now reads it instead of a hardcoded list, so
-- the admin display and the actual payout share the same source of truth.
-- The super-admin row is seeded locked at ₦100.
-- ==============================================================================

-- 1. Seed the config only if it does not exist (never clobbers admin edits).
INSERT INTO public.system_configs (key, value)
VALUES (
  'core_driver_fees',
  '{"participants":[
    {"id":"driver-1","name":"Elijah Ajibade","email":"developerelijah360@gmail.com","roleTitle":"Co-Founder & Lead Developer","driverType":"operational","amount":100,"locked":true},
    {"id":"driver-2","name":"Esther Adetayo","email":"estherbola888@gmail.com","roleTitle":"Core Operations Driver","driverType":"operational","amount":100},
    {"id":"driver-3","name":"Taiwo Oluwadahunsola","email":"ifoodeconomy@gmail.com","roleTitle":"Core Operations Driver","driverType":"operational","amount":50},
    {"id":"driver-4","name":"David Omokanye","email":"davidomokanye141@gmail.com","roleTitle":"Core Operations Driver","driverType":"operational","amount":50},
    {"id":"driver-5","name":"Fortune Etuk","email":"efortunefb@gmail.com","roleTitle":"Core Operations Driver","driverType":"operational","amount":50},
    {"id":"driver-6","name":"Tony Inyang","email":"tonyinyang118@gmail.com","roleTitle":"Core Operations Driver","driverType":"operational","amount":50},
    {"id":"driver-8","name":"Juliana Chikaodi Obinwanne","email":"shekinahexcellency@gmail.com","roleTitle":"Core Operations Driver","driverType":"operational","amount":25,"termNotice":"Commenced from Oct 1, 2026 Launch"},
    {"id":"driver-9","name":"Olubunmi Aluko","email":"bunmialuko2010@gmail.com","roleTitle":"Green Card Project Consultant & Core Driver","driverType":"operational","amount":50,"termNotice":"Commenced from Oct 1, 2026 Launch"},
    {"id":"driver-10","name":"Oluwafemi Olaleye","email":"femmaleye@gmail.com","roleTitle":"Core Partner (Finance)","driverType":"finance_partner","amount":100,"termNotice":"3-Year Statutory Term (Sept 27, 2026 - Sept 27, 2029)"}
  ]}'::jsonb
)
ON CONFLICT (key) DO NOTHING;

-- 2. Payout RPC: credit each configured driver their configured amount.
CREATE OR REPLACE FUNCTION public.distribute_core_driver_bonuses(
  p_member_id text,
  p_source_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_cfg jsonb;
  v_driver RECORD;
  v_new_bal NUMERIC;
  v_amount NUMERIC;
  v_legacy_emails TEXT[] := ARRAY[
    'developerelijah360@gmail.com',
    'estherbola888@gmail.com',
    'ifoodeconomy@gmail.com',
    'davidomokanye141@gmail.com',
    'efortunefb@gmail.com',
    'tonyinyang118@gmail.com'
  ];
BEGIN
  SELECT value INTO v_cfg FROM public.system_configs WHERE key = 'core_driver_fees';

  IF v_cfg IS NOT NULL
     AND jsonb_typeof(v_cfg->'participants') = 'array'
     AND jsonb_array_length(v_cfg->'participants') > 0 THEN
    -- Config-driven: credit each participant that has a matching account.
    FOR v_driver IN
      SELECT p.id, p.email, (elem->>'amount')::numeric AS amount
      FROM jsonb_array_elements(v_cfg->'participants') elem
      JOIN public.profiles p ON lower(p.email) = lower(elem->>'email')
    LOOP
      v_amount := round(COALESCE(v_driver.amount, 0), 2);
      CONTINUE WHEN v_amount <= 0;

      IF NOT EXISTS (
        SELECT 1 FROM public.wallet_ledger
        WHERE user_id = v_driver.id
          AND category = 'CORE_DRIVER_BONUS'
          AND reference_id = p_member_id
      ) THEN
        UPDATE public.profiles
        SET wallet_balance = COALESCE(wallet_balance, 0) + v_amount
        WHERE id = v_driver.id
        RETURNING wallet_balance INTO v_new_bal;

        INSERT INTO public.wallet_ledger (
          user_id, amount, balance_after, entry_type, category, status, reference_id, description, created_at
        ) VALUES (
          v_driver.id, v_amount, v_new_bal, 'CREDIT', 'CORE_DRIVER_BONUS', 'AVAILABLE', p_member_id,
          'Core Driver Growth Pool Share (₦' || v_amount::text || ') - ' || COALESCE(p_member_id, 'Green Card'),
          NOW()
        );
      END IF;
    END LOOP;
  ELSE
    -- Legacy fallback when the config is missing (Esther ₦100, others ₦50).
    FOR v_driver IN
      SELECT id, email, wallet_balance
      FROM public.profiles
      WHERE lower(email) = ANY(v_legacy_emails)
    LOOP
      v_amount := CASE
        WHEN lower(v_driver.email) = 'estherbola888@gmail.com' THEN 100.00
        ELSE 50.00
      END;

      IF NOT EXISTS (
        SELECT 1 FROM public.wallet_ledger
        WHERE user_id = v_driver.id
          AND category = 'CORE_DRIVER_BONUS'
          AND reference_id = p_member_id
      ) THEN
        UPDATE public.profiles
        SET wallet_balance = COALESCE(wallet_balance, 0) + v_amount
        WHERE id = v_driver.id
        RETURNING wallet_balance INTO v_new_bal;

        INSERT INTO public.wallet_ledger (
          user_id, amount, balance_after, entry_type, category, status, reference_id, description, created_at
        ) VALUES (
          v_driver.id, v_amount, v_new_bal, 'CREDIT', 'CORE_DRIVER_BONUS', 'AVAILABLE', p_member_id,
          'Core Driver Growth Pool Share (₦' || v_amount::text || ') - ' || COALESCE(p_member_id, 'Green Card'),
          NOW()
        );
      END IF;
    END LOOP;
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.distribute_core_driver_bonuses(text, uuid) TO authenticated, service_role;
