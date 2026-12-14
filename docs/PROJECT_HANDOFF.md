# AgroHeal — Project Handoff Brief

_A self-contained brief so another engineer or AI can pick this up and continue without prior context._

---

## 1. What the project is

AgroHeal / **Green Card Marketplace** — a monorepo for an agricultural community
platform: Green Card membership, a 5x7 matrix, farm slots, a wallet/ledger, and a
producer-to-consumer marketplace with escrow.

---

## 2. Repository layout

| Path | What it is |
|------|------------|
| `apps/web` | Member-facing app. React 19 + Vite + Tailwind + shadcn/ui. Dev port **5174**. |
| `apps/admin` | Admin dashboard. Vite + React. Dev port **5175**. |
| `packages/shared` | Shared types, labels, business rules. Imported via the `@shared` alias. |
| `supabase/sql` | Schema and migrations. |
| `supabase/seed` | Idempotent test seed data. |
| `supabase/functions` | Deno Edge Functions. |
| `docs` | `MARKETPLACE.md` (build plan/tracker), `MARKETPLACE_README.md`, `PROJECT_REVIEW.md`. |

Toolchain: Yarn 1.22.19, npm workspaces, Node >= 18. Root scripts:
`dev`, `web:dev`, `admin:dev`, `web:build`, `admin:build`, `web:typecheck`, `admin:typecheck`, `web:lint`, `admin:lint`.

---

## 3. The backend reality (read this first)

Two backends coexist:

- **Supabase** — Postgres + Auth + Edge Functions. Auth returns a JWT used to authenticate API calls.
- **`agroheal-server`** — a separate **Express** server (Render for production, Railway for dev/staging). **Its source is NOT in this monorepo.** It still carries some logic (wallets, matrix, checkout).

The **marketplace is deliberately Supabase-native** (Postgres RPCs + one Edge Function) and does **not** depend on that external Express repo. Money math is always server-side; the browser never decides amounts.

---

## 4. Environments & configuration

Supabase project refs:

| Env | Ref |
|-----|-----|
| Production | `ptowfacejneezksyhntk` |
| Dev | `exzomqrswbcuqeipatfo` |
| Test | `gdsyuziyqunmsmozvmtt` |

Frontend env variables (read by `apps/web/src/config/Index.ts`):

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY` (the anon/public key)
- `VITE_FLUTTERWAVE_PUBLIC_KEY` (required to open checkout)

Local overrides go in `apps/web/.env.local` (git-ignored). Note: `config/Index.ts` and `apiClient.ts` contain **hardcoded fallbacks** for the Supabase ref and `SERVER_API_URL` — treat those as fragile and always set env explicitly.

Admin app also uses the `VITE_` prefix (NOT `NEXT_PUBLIC_`).

---

## 5. The Green Card Marketplace — how it works

### Roles
Producer (seller), Buyer (consumer), NDC (Neighbourhood Distribution Centre operator), Admin.

### Data & logic (all in `supabase/sql/marketplace_schema.sql`)
- **8 tables**, row-level security, and **5 RPCs**:
  - `marketplace_create_order(p_buyer_id, p_stall_id, p_items, p_ndc_id, p_delivery_fee)`
  - `marketplace_confirm_upfront(p_order_id, p_flw_ref)`
  - `marketplace_release_escrow(p_order_id, p_actor_id)`
  - `marketplace_refund_escrow(p_order_id, p_actor_id, p_reason)`
  - `marketplace_set_stall_verification(p_stall_id, p_actor_id, p_status, p_organic_cert_ref)`
- **Escrow model:** buyer pays **10% upfront** (held in escrow); the remaining **90%** is released to the producer after NDC verification. Double-entry `marketplace_escrow_ledger` + `wallet_ledger`.
- **Payment verification:** `supabase/functions/marketplace-verify-payment` verifies the Flutterwave payment with a server-side secret and uses an advisory lock for idempotency, then calls `marketplace_confirm_upfront`.
- **Deterministic references:** `MKT-ORD-`, `MKT-ESC-HOLD-`, `MKT-ESC-REL-`, `MKT-ESC-REF-`.

### Flow (scratch to end)
1. Producer creates a **stall** (dashboard → Become a Producer). Admin **verifies** it (Organic / Verified).
2. Producer lists **products** (dashboard → My Stall).
3. Once the stall is verified, its active products are **publicly visible**.
4. A visitor browses `/marketplace` (**no login**), adds to cart.
5. At checkout (login required) → `marketplace_create_order` → order created `pending`, upfront = 10% computed server-side.
6. App opens Flutterwave for the 10% upfront → on success calls the edge function → `marketplace_confirm_upfront` → order `paid`, escrow HOLD row.
7. Producer delivers to the NDC.
8. NDC operator (or admin) confirms → `marketplace_release_escrow` → 90% credited to the producer's wallet, order `completed`.
9. Dispute/cancel → `marketplace_refund_escrow` (**admin only**) → refund, order `cancelled`.

### Routes
Public (no login): `/marketplace`, `/marketplace/product/:slug`, `/marketplace/stall/:slug`.
Dashboard (login): `/dashboard/marketplace/cart|checkout|orders|ndc|my-stall|become-producer`.
Admin: `/marketplace/stalls|products|orders|ndc`.

### Images
- Products store an **`images` array of URLs**. Producers enter them in My Stall as "Image URLs (comma-separated)".
- Rendered in the product-detail gallery, the cart, and the product card.
- Products with no image show a **map-pin placeholder**.
- There is **no upload** — URL entry only (host on R2/S3 and paste the link). Admin marketplace pages do not render images.

### Security note
RLS makes only **verified stalls + active products** publicly readable, so the storefront is safe to expose anonymously. A DB trigger (`trg_prevent_role_self_escalation`) blocks client-side role escalation.

---

## 6. Current state

- Branch **`marketplace`**, pushed and in sync with origin. Base commit: `main`.
- PR (base `main`): https://github.com/Agroheal/agroheal-monorepo/pull/new/marketplace
- Both typechecks pass. Escrow and refund flows verified end-to-end on the **test** project (`gdsyuziyqunmsmozvmtt`).
- Test accounts (password `Test1234!`): `producer@test.local`, `buyer@test.local`, `ndc@test.local`, `admin@test.local`.

---

## 7. Next steps

1. **Browser end-to-end** with a real Flutterwave **TEST** card. Needs `VITE_FLUTTERWAVE_PUBLIC_KEY` (`FLWPUBK_TEST-...`) in `apps/web/.env.local` and `marketplace-verify-payment` deployed to the test project with a TEST secret.
2. **Deploy the schema**: run `supabase/sql/marketplace_schema.sql` on **DEV**, then **PROD**, and deploy the edge function. The script is idempotent — `CREATE TABLE IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, and `DROP POLICY IF EXISTS` before recreating policies. It contains **no** `DROP TABLE` / `TRUNCATE` / `DELETE`.
3. **Reconcile a bug**: `supabase/sql/create_profile_on_signup.sql` inserts/updates `public.profiles.updated_at`, but that column is absent from `full_schema_dump.sql`. Fresh projects fail on signup; provision accounts directly instead.
4. **Confirm business rules**: the escrow split (10 / 90) and whether a marketplace commission applies.
5. **Merge** `marketplace` into `main`.

---

## 8. Constraints & conventions (must follow)

- **Idempotency:** every financial write uses a deterministic composite reference and a pre-check (e.g. `MKT-ESC-HOLD-<id>`) to guarantee zero duplicate credits.
- **Ledger parity:** `balance_after` is always computed as `current_balance + amount`.
- **Never `COUNT(*)` on `transactions`** as a proxy for distinct activations — webhooks/cron create duplicate rows. Use `COUNT(DISTINCT user_id)` or concrete provisioned records.
- **Legacy isolation:** all active financial queries enforce `is_legacy = false` and exclude Gingertown records.
- **Do not use the live production database for testing.** Use the dedicated test project.
- **`git push` only on explicit instruction.** Commit at coherent logical units.
- Business-critical logic (money, commissions) must live server-side.

---

## 9. Key files to start from

- `supabase/sql/marketplace_schema.sql` — the whole marketplace data model + RPCs.
- `supabase/functions/marketplace-verify-payment/index.ts` — payment verification.
- `supabase/seed/marketplace_seed.sql` — idempotent test data.
- `apps/web/src/store/useMarketplaceStore.ts` — marketplace client store.
- `apps/web/src/lib/apiClient.ts` — `apiClient.marketplace` (createOrder, verifyUpfrontPayment, releaseEscrow, refundEscrow, setStallVerification).
- `apps/web/src/routes/appRouter.tsx` — routing.
- `apps/web/src/components/layout/DashboardLayout.tsx` — dashboard nav.
- `apps/admin/src/main.tsx` — admin routes.
- `docs/MARKETPLACE.md` — build plan and progress tracker.
