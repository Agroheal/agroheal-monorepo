-- ============================================================================
-- Stop double commissions + close instalment plans on full payment (17 Dec 2026)
--
-- Incident: between 13 and 16 Dec the old server paid the ₦2,500 "Direct Combo
-- Referral Commission" twice for the same payment. Its two settle routes label
-- the commission differently:
--     TX1056-COMBO-<sponsor>                         (payment number)
--     TXCOMBO_1797423399435_52559-COMBO-<sponsor>    (gateway reference)
-- so its own "already paid?" check missed the second one. 5 sponsors, ₦12,500.
--
-- Also: a member on the Green Card instalment plan who then paid the rest in
-- one go (Combo) kept an OPEN plan, so the server kept taking their
-- commissions as "instalment repayments" and released a 2nd Starter Pack.
--
-- What this adds:
--   A. guard_duplicate_commission (wallet_ledger, before insert)
--      Works out which payment a commission belongs to, whichever label is
--      used. If the same person was already paid the same commission for the
--      same payment, the new row is still saved (so the server does not crash
--      half-way) but as REVERSED, and it is logged in
--      ops.blocked_duplicate_commissions. If the server has already added the
--      money to wallet_balance it is taken off again straight away; if the
--      server adds it a moment later, B cancels that.
--   B. apply_blocked_commission_balance_fix (profiles, before update)
--      Cancels the wallet_balance increase that belongs to a blocked duplicate.
--   C. close_instalment_plan_on_full_payment (transactions, after insert/update)
--      When a member with an open instalment plan pays a Combo that covers
--      the rest of the fee, the plan is marked FULLY_PAID with every
--      milestone ticked, so no more sweeps, Starter Packs or slots come from it.
--
-- None of these can stop a payment from going through: if anything inside
-- them fails, they log a warning and let the original write continue.
-- Safe to run more than once. One transaction: all or nothing.
-- ============================================================================

BEGIN;

-- Private schema: not exposed through the website API.
CREATE SCHEMA IF NOT EXISTS ops;
REVOKE ALL ON SCHEMA ops FROM PUBLIC;

CREATE TABLE IF NOT EXISTS ops.blocked_duplicate_commissions (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  blocked_at            timestamptz NOT NULL DEFAULT now(),
  user_id               uuid NOT NULL,
  amount                numeric NOT NULL,
  category              text,
  reference_id          text,
  original_reference_id text,
  tx_id                 bigint,
  ledger_id             uuid,
  expected_balance      numeric,      -- the balance_after the server wrote on the blocked row
  balance_fix           text NOT NULL DEFAULT 'pending'
    -- pending | fixed_now | fixed_on_update  (pending after a few minutes = check by hand)
);
REVOKE ALL ON ops.blocked_duplicate_commissions FROM PUBLIC;


-- Which payment does a commission label belong to?
--   'TX1056-COMBO-…'                 -> 1056
--   'TXCOMBO_1797…_52559-COMBO-…'    -> id of the transaction with that transaction_ref
CREATE OR REPLACE FUNCTION ops.commission_payment_id(p_ref text)
RETURNS bigint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_m  text[];
  v_id bigint;
BEGIN
  v_m := regexp_match(p_ref, '^TX_?(.+?)-(COMBO|GC|SP|SLOT)');
  IF v_m IS NULL THEN
    RETURN NULL;
  END IF;
  IF v_m[1] ~ '^\d+$' THEN
    RETURN v_m[1]::bigint;
  END IF;
  SELECT t.id INTO v_id FROM public.transactions t WHERE t.transaction_ref = v_m[1] ORDER BY t.id LIMIT 1;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION ops.commission_kind(p_ref text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT (regexp_match(p_ref, '^TX_?(.+?)-(COMBO|GC|SP|SLOT)'))[2];
$$;


-- ── A. Block a second payment of the same commission ────────────────────────
CREATE OR REPLACE FUNCTION public.guard_duplicate_commission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_kind     text;
  v_tx       bigint;
  v_orig_ref text;
  v_bal      numeric;
  v_fix      text := 'pending';
BEGIN
  IF NEW.entry_type IS DISTINCT FROM 'CREDIT'
     OR NEW.reference_id IS NULL
     OR upper(COALESCE(NEW.status, '')) = 'REVERSED' THEN
    RETURN NEW;
  END IF;

  v_kind := ops.commission_kind(NEW.reference_id);
  IF v_kind IS NULL THEN
    RETURN NEW;
  END IF;

  BEGIN
    v_tx := ops.commission_payment_id(NEW.reference_id);
    IF v_tx IS NULL THEN
      RETURN NEW;
    END IF;

    -- Two settle routes running at the same moment: make the second one wait
    -- for the first, so it sees the first one's row.
    PERFORM pg_advisory_xact_lock(
      hashtextextended(NEW.user_id::text || ':' || NEW.category || ':' || v_kind || ':' || v_tx::text, 0));

    SELECT w.reference_id INTO v_orig_ref
    FROM public.wallet_ledger w
    WHERE w.user_id = NEW.user_id
      AND w.category = NEW.category
      AND w.entry_type = 'CREDIT'
      AND upper(COALESCE(w.status, '')) <> 'REVERSED'
      AND w.reference_id LIKE 'TX%'
      AND ops.commission_kind(w.reference_id) = v_kind
      AND ops.commission_payment_id(w.reference_id) = v_tx
    LIMIT 1;

    IF v_orig_ref IS NULL THEN
      RETURN NEW;   -- first time: normal commission
    END IF;

    -- Duplicate. Keep the row (so the server carries on) but cancel it.
    NEW.status := 'REVERSED';
    NEW.description := COALESCE(NEW.description, '')
      || ' [AUTO-BLOCKED: already paid for payment #' || v_tx::text || ' as ' || v_orig_ref || ']';

    -- Has the server already added this money to the stored balance?
    SELECT p.wallet_balance INTO v_bal FROM public.profiles p WHERE p.id = NEW.user_id FOR UPDATE;
    IF NEW.balance_after IS NOT NULL AND v_bal IS NOT DISTINCT FROM NEW.balance_after THEN
      UPDATE public.profiles SET wallet_balance = wallet_balance - NEW.amount WHERE id = NEW.user_id;
      v_fix := 'fixed_now';
    END IF;

    INSERT INTO ops.blocked_duplicate_commissions
      (user_id, amount, category, reference_id, original_reference_id, tx_id, ledger_id, expected_balance, balance_fix)
    VALUES
      (NEW.user_id, NEW.amount, NEW.category, NEW.reference_id, v_orig_ref, v_tx, NEW.id, NEW.balance_after, v_fix);

    RAISE WARNING 'Duplicate commission blocked: user %, payment #%, % (already paid as %)',
      NEW.user_id, v_tx, NEW.reference_id, v_orig_ref;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'guard_duplicate_commission could not check % (%): commission let through', NEW.reference_id, SQLERRM;
  END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_duplicate_commission ON public.wallet_ledger;
CREATE TRIGGER trg_guard_duplicate_commission
  BEFORE INSERT ON public.wallet_ledger
  FOR EACH ROW EXECUTE FUNCTION public.guard_duplicate_commission();


-- ── B. Cancel the balance increase that belongs to a blocked duplicate ──────
CREATE OR REPLACE FUNCTION public.apply_blocked_commission_balance_fix()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id bigint;
BEGIN
  IF NEW.wallet_balance IS NULL OR OLD.wallet_balance IS NULL
     OR NEW.wallet_balance <= OLD.wallet_balance THEN
    RETURN NEW;
  END IF;

  BEGIN
    SELECT b.id INTO v_id
    FROM ops.blocked_duplicate_commissions b
    WHERE b.user_id = NEW.id
      AND b.balance_fix = 'pending'
      AND b.blocked_at > now() - interval '5 minutes'
      AND b.amount = NEW.wallet_balance - OLD.wallet_balance
      AND (b.expected_balance IS NULL OR b.expected_balance = NEW.wallet_balance)
    ORDER BY b.blocked_at
    LIMIT 1
    FOR UPDATE;

    IF v_id IS NOT NULL THEN
      NEW.wallet_balance := OLD.wallet_balance;
      UPDATE ops.blocked_duplicate_commissions SET balance_fix = 'fixed_on_update' WHERE id = v_id;
    END IF;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'apply_blocked_commission_balance_fix failed for % (%)', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_apply_blocked_commission_balance_fix ON public.profiles;
CREATE TRIGGER trg_apply_blocked_commission_balance_fix
  BEFORE UPDATE OF wallet_balance ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.apply_blocked_commission_balance_fix();


-- ── C. Close the instalment plan when the rest is paid in one go ────────────
CREATE OR REPLACE FUNCTION public.close_instalment_plan_on_full_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan      public.greencard_instalment_plans%ROWTYPE;
  v_amount    numeric;
  v_remaining numeric;
BEGIN
  IF lower(COALESCE(NEW.status, '')) NOT IN ('paid', 'success', 'completed') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND lower(COALESCE(OLD.status, '')) IN ('paid', 'success', 'completed') THEN
    RETURN NEW;   -- already counted
  END IF;
  IF NEW.user_id IS NULL OR COALESCE(NEW.project_category, '') NOT ILIKE '%combo%' THEN
    RETURN NEW;
  END IF;

  BEGIN
    v_amount := NULLIF(trim(NEW.amount::text), '')::numeric;

    SELECT * INTO v_plan
    FROM public.greencard_instalment_plans p
    WHERE p.user_id = NEW.user_id
      AND upper(COALESCE(p.status, '')) IN ('ACTIVE', 'OVERDUE')
      AND p.initial_payment_tx_id IS DISTINCT FROM NEW.id
    ORDER BY p.created_at DESC
    LIMIT 1
    FOR UPDATE;
    IF NOT FOUND THEN
      RETURN NEW;
    END IF;

    v_remaining := COALESCE(v_plan.total_registration_fee, 0) - COALESCE(v_plan.cumulative_paid, 0);
    IF v_remaining <= 0 OR v_amount IS NULL OR v_amount < v_remaining THEN
      RETURN NEW;   -- not a full payoff: leave the plan alone
    END IF;

    -- Record the payoff on the plan's payment history (once).
    -- Gateway payments are stored as 'flutterwave' in this table (Nomba included).
    INSERT INTO public.greencard_instalment_payments
      (plan_id, user_id, amount, principal_amount, overdue_charge_amount, reference,
       payment_method, transaction_id, balance_before, balance_after)
    SELECT v_plan.id, NEW.user_id, v_remaining, v_remaining, 0, NEW.transaction_ref,
           'flutterwave', NEW.id, v_plan.cumulative_paid, v_plan.total_registration_fee
    WHERE NOT EXISTS (
      SELECT 1 FROM public.greencard_instalment_payments x
      WHERE x.transaction_id = NEW.id OR (NEW.transaction_ref IS NOT NULL AND x.reference = NEW.transaction_ref)
    );

    -- The Combo already includes the Starter Pack, the slot and the sponsor's
    -- commission, so every milestone is ticked: none of them fire again.
    UPDATE public.greencard_instalment_plans
    SET status = 'FULLY_PAID',
        cumulative_paid = total_registration_fee,
        milestone_2k_activated = true,
        milestone_5k_sp_comm_paid = true,
        milestone_10k_sp_released = true,
        milestone_15k_slot_allocated = true,
        updated_at = now()
    WHERE id = v_plan.id;

    RAISE WARNING 'Instalment plan % closed: member % paid the rest (₦%) with payment #%',
      v_plan.id, NEW.user_id, v_remaining, NEW.id;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'close_instalment_plan_on_full_payment failed for payment #% (%)', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_close_instalment_plan_on_full_payment ON public.transactions;
CREATE TRIGGER trg_close_instalment_plan_on_full_payment
  AFTER INSERT OR UPDATE OF status ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.close_instalment_plan_on_full_payment();

COMMIT;


-- ── Check (every row should say ok = true) ──────────────────────────────────
SELECT 'double-commission lock is on' AS check_name,
       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_guard_duplicate_commission') AS ok
UNION ALL
SELECT 'balance fix is on',
       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_apply_blocked_commission_balance_fix')
UNION ALL
SELECT 'plan closes on full payment',
       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_close_instalment_plan_on_full_payment')
UNION ALL
SELECT 'label TX1056-COMBO-… is read as payment 1056',
       ops.commission_payment_id('TX1056-COMBO-8f57ad5b-b72f-450b-967d-fef69cba0cf3') = 1056;

-- ── For the team: run this any time to see blocked duplicates ───────────────
-- select blocked_at, user_id, amount, reference_id, original_reference_id, tx_id, balance_fix
-- from ops.blocked_duplicate_commissions order by blocked_at desc;
-- "pending" older than a few minutes = that person's balance may still be ₦X too high; tell Claude.
