-- ==============================================================================
-- Correction: Core Driver Growth Pool fees
--   Super admin (fotulaja@gmail.com) => ₦100 ; Esther Adetayo & Oluwafemi Olaleye => ₦50
-- ------------------------------------------------------------------------------
-- Fixes two defects:
--   1) The locked super-admin row pointed at 'developerelijah360@gmail.com', which
--      has no profile, so the real super admin (fotulaja@gmail.com) never earned
--      the ₦100 share — they only received the legacy ₦50.
--   2) Esther Adetayo (estherbola888@gmail.com) and Oluwafemi Olaleye
--      (femmaleye@gmail.com) were configured/paid ₦100 and must be ₦50 each.
--
-- Applies RETROACTIVELY: rewrites past AVAILABLE CORE_DRIVER_BONUS ledger rows and
-- adjusts each wallet balance by the exact net delta. REVERSED rows are left
-- untouched (they are voided and carry no balance effect).
-- Idempotent: safe to run more than once — deltas become 0 once already correct.
-- ==============================================================================

BEGIN;

-- 1. Fix the config: point the locked super-admin row at the real account, and set
--    Esther / Oluwafemi to ₦50. Every other participant is left exactly as-is.
UPDATE public.system_configs
SET value = jsonb_set(
      value,
      '{participants}',
      (
        SELECT jsonb_agg(
          CASE
            WHEN lower(elem->>'email') = 'developerelijah360@gmail.com'
              THEN jsonb_set(
                     jsonb_set(elem, '{email}', '"fotulaja@gmail.com"'::jsonb),
                     '{amount}', '100'::jsonb
                   )
            WHEN lower(elem->>'email') IN ('estherbola888@gmail.com', 'femmaleye@gmail.com')
              THEN jsonb_set(elem, '{amount}', '50'::jsonb)
            ELSE elem
          END
          ORDER BY ord
        )
        FROM jsonb_array_elements(value->'participants') WITH ORDINALITY AS t(elem, ord)
      )
    )
WHERE key = 'core_driver_fees'
  AND jsonb_typeof(value->'participants') = 'array';

-- 2. Rewrite past AVAILABLE ledger amounts and adjust wallet balances by the exact
--    net delta (the delta is computed from the PRE-update values in this statement).
WITH target(email, new_amount) AS (
  VALUES
    ('fotulaja@gmail.com',        100.00::numeric),
    ('estherbola888@gmail.com',    50.00::numeric),
    ('femmaleye@gmail.com',        50.00::numeric)
),
deltas AS (
  SELECT p.id AS user_id, SUM(t.new_amount - wl.amount) AS delta
  FROM public.wallet_ledger wl
  JOIN public.profiles p ON p.id = wl.user_id
  JOIN target t ON lower(p.email) = t.email
  WHERE wl.category = 'CORE_DRIVER_BONUS'
    AND upper(wl.status) = 'AVAILABLE'
  GROUP BY p.id
),
ledger_upd AS (
  UPDATE public.wallet_ledger wl
  SET amount = t.new_amount,
      description = 'Core Driver Growth Pool Share (₦' || t.new_amount::text || ') - '
                    || COALESCE(wl.reference_id, 'Green Card')
  FROM public.profiles p
  JOIN target t ON lower(p.email) = t.email
  WHERE wl.user_id = p.id
    AND wl.category = 'CORE_DRIVER_BONUS'
    AND upper(wl.status) = 'AVAILABLE'
  RETURNING wl.user_id
)
UPDATE public.profiles p
SET wallet_balance = COALESCE(p.wallet_balance, 0) + d.delta
FROM deltas d
WHERE p.id = d.user_id;

COMMIT;

-- ==============================================================================
-- Verify (read-only) — run after COMMIT and paste the result back:
-- ------------------------------------------------------------------------------
-- SELECT p.email,
--        wl.amount,
--        upper(wl.status) AS status,
--        COUNT(*)         AS entries,
--        SUM(wl.amount)   AS total_naira
-- FROM public.wallet_ledger wl
-- JOIN public.profiles p ON p.id = wl.user_id
-- WHERE wl.category = 'CORE_DRIVER_BONUS'
--   AND lower(p.email) IN ('fotulaja@gmail.com','estherbola888@gmail.com','femmaleye@gmail.com')
-- GROUP BY 1, 2, 3
-- ORDER BY 1, 2, 3;
--
-- SELECT p.email, p.wallet_balance, p.role
-- FROM public.profiles p
-- WHERE lower(p.email) IN ('fotulaja@gmail.com','estherbola888@gmail.com','femmaleye@gmail.com')
-- ORDER BY 1;
--
-- SELECT value FROM public.system_configs WHERE key = 'core_driver_fees';
-- ==============================================================================
