# AgroHeal — Project Review

_A factual review of the current state of the AgroHeal monorepo. No marketing copy._

---

## 1. What it is

A monorepo for **AgroHeal / Green Card Marketplace** — an agricultural community
platform built around Green Card membership, a 5x7 matrix, farm slots, a
wallet/ledger, and a producer-to-consumer marketplace with escrow.

---

## 2. Repository & architecture

- **`apps/web`** — member-facing app. React 19 + Vite + Tailwind + shadcn/ui. Dev port **5174**.
- **`apps/admin`** — admin dashboard. Vite. Dev port **5175**.
- **`packages/shared`** — shared types, labels and business rules, imported via the `@shared` alias.
- **`supabase/`** — SQL schema/migrations, seeds and Edge Functions.
- Root scripts: `dev`, `web:dev`, `admin:dev`, `web:build`, `admin:build`, `web:typecheck`, `admin:typecheck`, `web:lint`, `admin:lint`.
- Toolchain: Yarn 1.22.19, npm workspaces, Node >= 18.

---

## 3. The backend reality

Two backends coexist:

- **Supabase** — Postgres + Auth + Edge Functions. Auth returns a JWT used to authenticate API calls.
- **`agroheal-server`** — a separate **Express** server (Render for production, Railway for dev/staging). **Its source is NOT in this monorepo.** It still carries some business logic (wallets, matrix, checkout).

The **marketplace was deliberately built Supabase-native** (Postgres RPCs + a single Edge Function), so it does **not** depend on that external Express repo. This keeps payment secrets server-side and the money math atomic.

---

## 4. What's built (feature inventory)

- Membership / Green Card activation, farm slots, member dashboard.
- Wallet and double-entry ledger.
- Referral / affiliate and compound referrals.
- Courses, group farms, transactions ledger, notifications.
- Admin dashboard: users, products, transactions, CSV/Excel export.

---

## 5. The Green Card Marketplace

- **Schema:** 8 tables + row-level security + 5 RPCs — `supabase/sql/marketplace_schema.sql`.
- **Escrow model:** 10% upfront held in escrow, 90% released to the producer after NDC verification. Double-entry `marketplace_escrow_ledger` + `wallet_ledger`.
- **Payment verification:** `supabase/functions/marketplace-verify-payment` — verifies the Flutterwave payment with a server-side secret, uses an advisory lock for idempotency.
- **Frontend (public):** browse, product detail, stall detail — visible without login.
- **Frontend (dashboard):** cart, checkout, orders, NDC console, my-stall, become-producer.
- **Admin:** stalls, products, orders, NDC centres.
- **Discoverability:** header nav link + "Fresh from verified farms" section on the home page.

Money is always computed server-side; the browser never decides amounts.

---

## 6. Current status

- Branch **`marketplace`** pushed and in sync with `origin/marketplace`.
- Open a PR with base `main`: https://github.com/Agroheal/agroheal-monorepo/pull/new/marketplace
- Both typechecks pass. Escrow and refund flows verified end-to-end on the test Supabase project (`gdsyuziyqunmsmozvmtt`).
- **Remaining:** browser end-to-end with a real Flutterwave **TEST** card (needs TEST keys and deploying the verify function); then run the one SQL file on **DEV then PROD** and deploy the Edge Function.

---

## 7. Gaps, risks & open questions

- **Public marketplace link** did not exist — now fixed.
- **Express backend source is missing** from the repo — fragility if anyone assumes the project is Supabase-only (the root `README.md` is misleading).
- **Hardcoded fallbacks** for `SERVER_API_URL` and the Supabase project refs in `config/Index.ts` and `apiClient.ts`.
- **Signup trigger mismatch:** `create_profile_on_signup.sql` references a `profiles.updated_at` column that is absent from `full_schema_dump.sql`.
- **Undecided business rules:** the escrow split (10 / 90) and whether a marketplace commission applies to orders.
- The **5x7 matrix is paused**; marketplace product-sale commission rules are still open.

---

## 8. Recommended next round

1. Wire Flutterwave **TEST** keys and finish the browser end-to-end test.
2. Run the marketplace SQL on **DEV**, then **PROD**; deploy the verify function.
3. Reconcile the signup-trigger / `updated_at` mismatch.
4. Decide the escrow split and marketplace commission rules.
5. Merge `marketplace` into `main`.
