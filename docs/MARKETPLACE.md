# Green Card Marketplace — Build Plan & Progress Tracker

> A Producer–Consumer superstructure connecting farmers, processors and consumers.
>
> **Status legend:** `[x]` done · `[~]` in progress · `[ ]` pending

---

## Table of Contents

- [1. Overview](#1-overview)
- [2. Source of Truth & Locked Decisions](#2-source-of-truth--locked-decisions)
- [3. Reusable Infrastructure Already in the Repo](#3-reusable-infrastructure-already-in-the-repo)
- [4. Business Model (from prd.md)](#4-business-model-from-prdmd)
- [5. Target Architecture](#5-target-architecture)
  - [5.1 Data Model](#51-data-model)
  - [5.2 Postgres RPCs](#52-postgres-rpcs)
  - [5.3 Edge Functions](#53-edge-functions)
  - [5.4 Web App (apps/web)](#54-web-app-appsweb)
  - [5.5 Admin App (apps/admin)](#55-admin-app-appsadmin)
  - [5.6 Shared Package](#56-shared-package)
- [6. Phased Build Checklist](#6-phased-build-checklist)
- [7. Open Questions / Verification Needed](#7-open-questions--verification-needed)
- [8. How to Run & Verify](#8-how-to-run--verify)

---

## 1. Overview

The Green Card Marketplace is **not** an ordinary online food shop. It is a Producer–Consumer
superstructure that connects organized consumer neighbourhoods and LGA group farms directly with
individual farmers and food processors, so that production is organized around identified demand,
intermediaries are reduced, and the supply chain stays transparent and traceable.

It is an additive domain inside the existing AgroHeal monorepo — it reuses the current auth,
wallet/ledger, farm-group, admin and RBAC infrastructure rather than replacing it.

---

## 2. Source of Truth & Locked Decisions

- **Spec:** [`prd.md`](../prd.md) — *"Green Card Marketplace — Web Development Brief"*.
- **Decisions locked in the prior session** (confirmed by the user):

  | # | Decision | Locked choice |
  |---|----------|---------------|
  | 1 | Build approach | **Supabase-native** — Postgres `SECURITY DEFINER` RPCs + Edge Functions. **No dependency** on the external `agroheal-server` Express repo. |
  | 2 | Where it lives | `apps/web` (member/producer/consumer experience) + `apps/admin` (oversight). |
  | 3 | RBAC | Add **Producer** and **NDC Operator** roles to `packages/shared/src/roles.ts`. |
  | 4 | Spec conflict | The marketplace brief (Organic/Verified, NDC, escrow) is **authoritative for the marketplace**. The existing 5×7 / PQV engine continues to govern product-sale commissions only. |

- **Payment gateway:** **Flutterwave only** (Paystack deprecated — see `TODO.md`).
- **Financial invariant:** all money movement is backend-validated (RPC/Edge Function), never
  trusted from the client. Escrow, commissions and payouts write double-entry rows to the ledger.

---

## 3. Reusable Infrastructure Already in the Repo

These building blocks already exist and should be **reused, not rebuilt**:

- [x] **Auth** — Supabase Auth; JWT session (`apps/web/src/hooks/useAuth.ts`).
- [x] **Profiles & roles** — `profiles` table (`role`, `member_id`, `kyc_status`, bank fields) + RBAC in `packages/shared/src/roles.ts`.
- [x] **Wallet + double-entry ledger** — `profiles.wallet_balance` / `referral_earnings` + `wallet_ledger` (category, `entry_type`, `balance_after`, `reference_id`).
- [x] **Atomic split-payment RPC pattern** — [`add_pay_checkout_with_split_rpc.sql`](../supabase/sql/add_pay_checkout_with_split_rpc.sql).
- [x] **Payment-verification Edge Function pattern** — [`verify-payment/index.ts`](../supabase/functions/verify-payment/index.ts) (server-side Flutterwave secret, idempotency check, `payment_logs`).
- [x] **Farm groups** — `farm_groups` + `farm_records` + `farm_sales` (LGA group farms already modelled).
- [x] **Nigeria location dictionary** — `packages/shared/src/nigeriaLocations.ts` (36 states + 774 LGAs) for market/stall location filters.
- [x] **Excel export** — `packages/shared/src/excelExport.ts` (`exportToExcel`).
- [x] **Currency formatter** — `formatNaira()` in `packages/shared/src/businessRules.ts`.
- [x] **Admin CRUD pattern** — `MembersPage` + `useAdminMembers` + `recordAuditEvent` + `useAdminAuth`.
- [x] **Admin shell / nav** — `apps/admin/src/components/layout/AdminLayout.tsx` (`navGroups`, role visibility flags).
- [x] **Web dashboard shell / nav** — `apps/web/src/components/layout/DashboardLayout.tsx` (`getNavGroups()`).
- [x] **Routing** — `apps/web/src/routes/appRouter.tsx`, `apps/admin/src/main.tsx`.
- [x] **shadcn/ui primitives** — both apps (`components/ui/*`).
- [x] **`system_configs`** — for marketplace economic parameters / feature flags.

---

## 4. Business Model (from prd.md)

### Product categories
- **Green Card Organic** — strictly organically produced, traceable to source, producer must meet
  organic production + verification standards.
- **Green Card Verified** — authentic, traceable, quality-assured (e.g. palm oil, groundnut oil,
  honey, spices) from credible producers who may not yet be certified organic. Requires supplier
  verification, food-safety compliance, and transparency uploads (standards, raw-material sources,
  ingredients, processing methods). Must be labelled *Verified*, never *Organic*.

### Participant groups
1. **Consumer Neighbourhoods** — organized groups that aggregate demand and place bulk orders.
2. **LGA Group Farms** — community farming groups producing for identified consumer markets.
3. **Individual Farmers** — independent producers listing farm produce.
4. **Food Processors** — verified processors listing processed products.

### Essential features
Individual producer stalls · product listings (description, price, quantity, availability) ·
clear Organic/Verified classification · producer profile, location & verification info · upload
facility for production/processing standards · search by product / producer / neighbourhood / LGA /
state · bulk ordering · direct producer–consumer transactions · order confirmation, payment
tracking, delivery coordination · harvest-schedule / capacity / stock updates · product & producer
traceability.

### Payment / settlement (escrow + NDC)
- **Neighbourhood Distribution Centre (NDC)** — the local hub that receives, verifies and
  coordinates handover.
- **Escrow release:** buyer pays **10% upfront** to place an order; the remaining **90% is released
  to the producer after NDC verification** of the delivered goods.
  *(Per the pitch deck / project notes — confirm exact percentages against the final signed spec;
  see [§7](#7-open-questions--verification-needed).)*

---

## 5. Target Architecture

### 5.1 Data Model

New tables (all `public`, RLS-enabled, snake_case, `project_category`-aware where relevant):

| Table | Purpose | Key columns |
|-------|---------|-------------|
| `marketplace_stalls` | One online stall per producer (farmer / group farm / processor). | `id`, `owner_id` → `profiles.id`, `stall_type` (`individual_farmer`\|`group_farm`\|`processor`), `farm_id` → `farm_groups.id` (nullable), `display_name`, `slug`, `tier` (`organic`\|`verified`), `bio`, `state`, `lga`, `address`, `verification_status` (`pending`\|`verified`\|`rejected`), `organic_cert_ref`, timestamps |
| `marketplace_stall_standards` | Uploaded production/processing standards + raw-material & ingredient declarations. | `id`, `stall_id`, `doc_type`, `file_url`, `notes`, `uploaded_by`, `created_at` |
| `marketplace_products` | Product listings. | `id`, `stall_id`, `name`, `slug`, `description`, `category`, `tier` (`organic`\|`verified`), `unit`, `price_per_unit`, `available_quantity`, `harvest_schedule`, `images` jsonb, `status` (`draft`\|`active`\|`out_of_stock`\|`archived`), timestamps |
| `ndc_centres` | Neighbourhood Distribution Centres. | `id`, `name`, `slug`, `operator_id` → `profiles.id`, `state`, `lga`, `address`, `capacity`, `status` (`active`\|`inactive`), `created_at` |
| `marketplace_orders` | Bulk orders. | `id`, `buyer_id`, `stall_id`, `ndc_id`, `order_number`, `status` (`pending`\|`paid`\|`confirmed`\|`dispatched`\|`delivered`\|`completed`\|`cancelled`\|`disputed`), `subtotal`, `delivery_fee`, `total`, `escrow_upfront`, `escrow_released`, `project_category`, timestamps |
| `marketplace_order_items` | Line items. | `id`, `order_id`, `product_id`, `quantity`, `unit_price`, `line_total` |
| `marketplace_escrow_ledger` | Double-entry escrow movements (mirrors `wallet_ledger`). | `id`, `order_id`, `entry_type` (`HOLD`\|`RELEASE`\|`REFUND`), `amount`, `balance_after`, `recipient_id`, `status`, `reference_id`, `description`, `created_at` |
| `marketplace_deliveries` | Delivery coordination + NDC verification. | `id`, `order_id`, `ndc_id`, `courier`, `status`, `dispatched_at`, `delivered_at`, `verified_by`, `verified_at`, `verification_notes` |

**Extends (not new):** `profiles` gains producer-facing KYC reuse (`kyc_status`, bank fields already exist).

### 5.2 Postgres RPCs

All `SECURITY DEFINER`, `SET search_path TO 'public'`, returning `jsonb`, following
`pay_checkout_with_split` conventions (atomic, ledger-writing, idempotent references):

| RPC | Responsibility |
|-----|----------------|
| `marketplace_create_order(p_buyer_id, p_stall_id, p_items jsonb, p_ndc_id, p_delivery_fee)` | Atomically create order + items, compute totals, park escrow at `HOLD`. |
| `marketplace_confirm_upfront(p_order_id, p_flw_ref)` | Record 10% upfront payment, move order → `paid`. |
| `marketplace_release_escrow(p_order_id, p_ndc_operator_id)` | NDC verifies delivery → release 90% to producer via `wallet_ledger` debit/credit + platform commission; move order → `completed`. |
| `marketplace_refund_escrow(p_order_id, p_admin_id, p_reason)` | Dispute/cancel path — release held escrow back to buyer. |
| `marketplace_set_stall_verification(p_stall_id, p_admin_id, p_status, p_organic_cert_ref)` | Admin verification of a stall + tier assignment. |

Reference conventions (deterministic, idempotent): `MKT-ORD-<id>`, `MKT-ESC-HOLD-<id>`,
`MKT-ESC-REL-<id>`, crafted per the AGENTS.md dedup/idempotency invariant.

### 5.3 Edge Functions

| Function | Trigger | Responsibility |
|----------|---------|----------------|
| `marketplace-verify-payment` | Client (bulk-order checkout) | Verify Flutterwave bulk-order payment; guard that the paid amount covers the server-computed upfront; call `marketplace_confirm_upfront`; log to `payment_logs`. Reuses the `verify-slot-payment` pattern (server-side secret + advisory-lock idempotency, no client trust). |
| Flutterwave webhook | Flutterwave webhook | **Deferred.** No Flutterwave webhook exists in the repo today (only `paystack-webhook`). The client-triggered verify function above already provides idempotency via `try_acquire_lock`. A dedicated webhook can be added later for out-of-band settlement (see §7). |

### 5.4 Web App (apps/web)

**Public**
- `/marketplace` — browse listings; filter by tier (Organic/Verified), product, producer, neighbourhood, LGA, state.
- `/marketplace/product/:slug` — product detail.
- `/marketplace/stall/:slug` — producer stall (profile, location, verification, standards uploads, harvest schedule).

**Dashboard** (`/dashboard/marketplace/*`, inherits `ProtectedRoute` + `RequireSubscription`)
- `become-producer` — producer onboarding → creates a stall.
- `my-stall` — manage stall + products + standards uploads.
- `cart` / `checkout` — bulk order checkout (Flutterwave) → escrow `HOLD`.
- `orders` — buyer order history + escrow status.
- `ndc` — **NDC Operator** console (role-gated): verify deliveries, release escrow.

**New code:** `components/marketplace/*`, `store/useMarketplaceStore.ts`, plus `apiClient` marketplace
namespace methods.

### 5.5 Admin App (apps/admin)

New routes inside the `AdminLayout` children + `navGroups` entries (with visibility flags):

- `/marketplace/stalls` — **Stall Verification** (approve/reject, assign Organic/Verified tier).
- `/marketplace/products` — product moderation.
- `/marketplace/orders` — order + escrow oversight, force-release/refund.
- `/marketplace/ndc` — NDC centres CRUD (assign operators).

**New code:** `pages/MarketplaceStallsPage.tsx`, `pages/MarketplaceProductsPage.tsx`,
`pages/MarketplaceOrdersPage.tsx`, `pages/NdcCentresPage.tsx` (self-contained — each page owns its
table, filters, and dialogs/forms). Routes wired in `main.tsx`; sidebar wired in
`components/layout/AdminLayout.tsx` (`navGroups`).

### 5.6 Shared Package

- `roles.ts` — **done:** added `PRODUCER` + `NDC_OPERATOR` to `UserRole`, extended `parseUserRole`
  (`farmer`/`processor` → producer, `ndc` → ndc_operator), added `ROLE_HIERARCHY_RANK` entries
  (rank `0`, alongside members), and added predicates `isProducer`, `isNdcOperator`,
  `canManageMarketplace`.
  - **Note:** `RoleCapability`, `ALL_ROLE_PRIVILEGES` and `getVisibleRoleCapabilities()` were
    intentionally **left unchanged** — the admin matrix in
    [`RolePrivilegeMatrix.tsx`](../apps/admin/src/components/admin/RolePrivilegeMatrix.tsx) renders
    an exhaustive `Record<RoleCapability, …>`, so new capability keys would break typecheck and
    pollute the administrative tier matrix. Marketplace oversight reuses `canManageMarketplace`
    (platform admins only).
- New `marketplace.ts` — **done:** types (`StallType`, `ProductTier`, `MarketplaceStall`,
  `MarketplaceProduct`, `MarketplaceOrder`, `MarketplaceOrderItem`, `EscrowLedgerEntry`,
  `NdcCentre`) + status enums + label maps + escrow split helpers, re-exported from `index.ts`.

---

## 6. Phased Build Checklist

### Phase 0 — Governance & groundwork
- [x] Source documents reviewed (`prd.md`, `TODO.md`, schema, payment pattern).
- [x] Existing reusable infrastructure identified (§3).
- [x] Architecture + data model designed (§5).
- [ ] Confirm escrow percentages (10% / 90%) and NDC definition against final signed spec.

### Phase 1 — Shared foundation
- [x] Add `PRODUCER` + `NDC_OPERATOR` roles and marketplace helpers to `packages/shared/src/roles.ts`.
- [x] Create `packages/shared/src/marketplace.ts` (types + enums + helpers) and export from `index.ts`.
- [x] Reflect the two new participant roles in the admin `RoleBadge` (`apps/admin/src/components/admin/MemberBadges.tsx`).

### Phase 2 — Database (schema + RLS + RPCs)
- [x] Migration: create the 8 marketplace tables (§5.1) with indexes + FKs — [`supabase/sql/marketplace_schema.sql`](../supabase/sql/marketplace_schema.sql).
- [x] RLS policies (producer owns own stall/products; buyer sees own orders; NDC operator scoped to their centre; admins full).
- [x] RPCs (§5.2): `marketplace_create_order`, `marketplace_confirm_upfront`, `marketplace_release_escrow`, `marketplace_refund_escrow`, `marketplace_set_stall_verification`.
- [ ] Apply migration to **DEV**, then **PROD** (explicit go required).

### Phase 3 — Edge Functions
- [x] `marketplace-verify-payment` (Flutterwave, server-side secret, amount guard, advisory-lock idempotency → `marketplace_confirm_upfront`).
- [ ] Flutterwave webhook for `MKT_`-prefixed references (**deferred** — no Flutterwave webhook exists in-repo; client-triggered verify already idempotent. See §5.3 / §7).

### Phase 4 — Web: browse & producer
- [x] Public browse + product detail + stall pages (`page/website/marketplace/{MarketplaceBrowse,MarketplaceProductDetail,MarketplaceStallDetail}.tsx`).
- [x] Producer onboarding (`dashboard/marketplace/BecomeProducer.tsx`) + `MyStall.tsx` management + standards uploads.
- [x] `store/useMarketplaceStore.ts` + `apiClient.marketplace` methods.

### Phase 5 — Web: orders, escrow & NDC
- [x] Bulk-cart (`MarketplaceCart.tsx`) + checkout (`MarketplaceCheckout.tsx`) → escrow `HOLD`.
- [x] Buyer orders page (`MarketplaceOrders.tsx`) with escrow status.
- [x] NDC Operator console (`NdcConsole.tsx`, verify delivery → release escrow).

### Phase 6 — Admin oversight
- [x] Stall Verification page (`MarketplaceStallsPage.tsx`) + tier assignment.
- [x] Product moderation (`MarketplaceProductsPage.tsx`).
- [x] Orders + escrow oversight (`MarketplaceOrdersPage.tsx`; force release / refund).
- [x] NDC centres CRUD (`NdcCentresPage.tsx`).
- [x] Wire routes + sidebar (`AdminLayout` `navGroups`) + role visibility; web routes wired in `routes/appRouter.tsx` + `DashboardLayout` nav.

### Phase 7 — Verification & docs
- [x] `npm run web:typecheck` and `npm run admin:typecheck` clean.
- [x] Provisioned the dedicated **test Supabase project** (`gdsyuziyqunmsmozvmtt`): base schema + marketplace migration + seed applied — see §8.1.
- [x] **Escrow dry-run passed on the test project** — create → 10% HOLD → release 90% to producer; admin refund; idempotency (no duplicate ledger rows); authorization guards (non-admin refund rejected).
- [ ] Browser E2E with a real Flutterwave **TEST** card — needs `VITE_FLUTTERWAVE_PUBLIC_KEY` + `marketplace-verify-payment` deployed with a TEST secret.
- [ ] Update `TODO.md` with marketplace milestone entries.

---

## 7. Open Questions / Verification Needed

1. **Escrow split** — confirm the exact upfront/after-verification percentages (10% / 90% assumed).
2. **Marketplace commission** — which pool (if any) applies to marketplace order value? The 5×7
   matrix is currently **paused**; the brief only specifies "reduce intermediaries".
3. **`orders` / `products` table on PROD** — the local schema dump is a partial dev snapshot and does
   **not** contain the `orders` / `products` / `transactions` tables that the admin app references.
   Pull the live prod schema before naming new tables, to avoid collision or duplication.
4. **NDC definition & operator onboarding** — is an NDC operator an existing member promoted by an
   admin, or a new applicant?
5. **Delivery logistics** — is delivery handled by NDC, producer, or a third party?

---

## 8. How to Run & Verify

From the monorepo root:

```bash
yarn install            # install dependencies
yarn dev                # web + admin dev servers (Vite)

yarn web:typecheck      # type-check apps/web (+ shared)
yarn admin:typecheck    # type-check apps/admin (+ shared)
```

> Per `AGENTS.md`, run typecheck/lint/build **only** when pushing, and only for the workspaces
> actually touched. DB migrations are applied to **DEV → PROD** with an explicit go.

### 8.1 Test against a dedicated test project (never the live DB)

The whole point is that **nothing we build ticks touches the live database.** The marketplace
is tested against an isolated **dedicated test Supabase project** with **Flutterwave TEST keys**.

**Why not the live DB?** Today `apps/web/.env` points at PROD Supabase (`ptowfacejneezksyhntk`)
+ the PROD Render backend + the **LIVE** Flutterwave key. Running a test order there would move
real money and write real ledger rows. Isolation is mandatory.

**One-time setup:**

1. **Create the project** — Supabase dashboard → *New project* → name it e.g. `agroheal-marketplace-test`
   (free tier is fine). Copy the **Project URL**, **anon key**, and **service_role key**.
2. **Apply the base schema** — Dashboard → *SQL Editor* → paste & run
   [`supabase/sql/full_schema_dump.sql`](../supabase/sql/full_schema_dump.sql)
   (idempotent: `CREATE … IF NOT EXISTS` + `DROP TRIGGER IF EXISTS`).
3. **Apply the marketplace migration** — same SQL Editor → paste & run
   [`supabase/sql/marketplace_schema.sql`](../supabase/sql/marketplace_schema.sql).
4. **Sign up 3 test accounts through the app UI** (this is what creates matching `auth.users`
   + `profiles` rows; `profiles.id` FK-requires an auth user):
   - `producer@test.local` — the stall owner
   - `buyer@test.local` — places the order
   - `ndc@test.local` — the NDC operator who verifies + releases escrow

   > **Heads-up:** the schema dump does **not** include the `auth.users → profiles` signup
   > trigger, and [`create_profile_on_signup.sql`](../supabase/sql/create_profile_on_signup.sql)
   > references a `profiles.updated_at` column this schema doesn't have — so app sign-ups won't
   > auto-create profiles on a fresh test project. Provision the accounts directly instead
   > (insert into `auth.users` + `auth.identities` + `public.profiles`; set the `*_token` columns
   > to `''`, otherwise GoTrue login returns HTTP 500).
5. **Seed sample data** — SQL Editor → run
   [`supabase/seed/marketplace_seed.sql`](../supabase/seed/marketplace_seed.sql)
   after editing its two email variables to the accounts from step 4.
   This creates a verified/organic stall (`test-organic-farm`) with 3 active products and a
   `test-ndc-centre` run by the NDC account.
6. **Point the app at the test project** — create `apps/web/.env.local` (git-ignored) to override
   `apps/web/.env` for local dev only:

   ```dotenv
   VITE_SUPABASE_URL=https://<your-test-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<your-test-anon-key>
   VITE_FLUTTERWAVE_PUBLIC_KEY=FLWPUBK_TEST-xxxxxxxx
   ```

   Vite loads `.env.local` **above** `.env`, so this redirects dev to the test project without
   editing the committed file. (Leave the values commented until the project exists — while
   commented, the app falls back to `.env`.)
7. **Deploy the Edge Function** (needed for the payment step):
   `supabase functions deploy marketplace-verify-payment` with `FLUTTERWAVE_SECRET_KEY` set to a
   **TEST** secret on that project, and `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` for the test project.

**Roles:** the `trg_prevent_role_self_escalation` trigger blocks clients from raising their own
role. To grant the `producer` / `ndc_operator` roles, set them as an admin/service role
(e.g. in the SQL Editor as `postgres`). The marketplace RLS itself only checks ownership
(`owner_id = auth.uid()`), so the flows work even before roles are granted — the role only
affects sidebar/role gating.

### 8.2 End-to-end escrow dry-run (Phase 7)

With the test project wired up (8.1), run the full loop and confirm each checkpoint:

1. Sign in as `producer@test.local` → **Dashboard → Marketplace → My Stall** to see the seeded
   stall + products (`/dashboard/marketplace/my-stall`).
2. Sign in as `buyer@test.local` → open the public **Marketplace**
   (`/marketplace`), open `test-organic-farm`, add a product to the cart → **Checkout**.
3. Pay the **10% upfront** with a Flutterwave **test card**. Expect:
   - `marketplace_orders.status` → `paid`
   - one `marketplace_escrow_ledger` row, `entry_type = 'HOLD'`, `reference_id = 'MKT-ESC-HOLD-<order id>'`.
4. Sign in as `ndc@test.local` → **Dashboard → Marketplace → NDC Console**
   (`/dashboard/marketplace/ndc`) → verify the delivery and **release escrow**. Expect:
   - `marketplace_orders.status` → `completed`, `escrow_released = total − upfront`
   - `profiles.wallet_balance` for the producer credited, **plus** a `wallet_ledger` CREDIT row
     `category = 'MARKETPLACE_SALE'`, `reference_id = 'MKT-ESC-REL-<order id>'`.
5. Re-run step 3/4 actions → confirm **idempotency** (no duplicate ledger rows).
6. Admin app → **Marketplace → Orders** → force-release / refund on a second order and confirm
   the refund path credits the buyer (`MARKETPLACE_REFUND`, `MKT-ESC-REF-<order id>`).

> Ledger sanity per `AGENTS.md` §8: use the deterministic `reference_id`s (not `COUNT(*)`) to
> verify exactly one HOLD per order, one RELEASE **or** one REFUND per order.

### 8.3 Marketplace push notifications

The web app already has a PWA manifest. The service worker adds Web Push support, and the member
dashboard asks signed-in users to enable marketplace notifications. Notifications are sent to the
other parties on an order when a new marketplace order-timeline event is recorded. The current
marketplace has order updates, not buyer/vendor chat.

Before deploying:

1. Generate a VAPID key pair with `npx web-push generate-vapid-keys`.
2. Set `VITE_VAPID_PUBLIC_KEY` to the public key for the web build.
3. Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` on the Supabase project for
   the `marketplace-push-notification` Edge Function. `VAPID_SUBJECT` should be a valid `mailto:`
   contact or HTTPS URL.
4. In the Supabase SQL Editor, store the project URL and service-role key in Vault using secret
   names `marketplace_push_supabase_url` and `marketplace_push_service_role_key`:

   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co', 'marketplace_push_supabase_url');
   select vault.create_secret('<service-role-key>', 'marketplace_push_service_role_key');
   ```

   Replace the placeholders locally; do not commit real values.
5. Apply [`supabase/sql/marketplace_push_notifications.sql`](../supabase/sql/marketplace_push_notifications.sql)
   and deploy `marketplace-push-notification` to the same Supabase project.

The subscription table is user-scoped with RLS. The database trigger sends only the event ID to
the Edge Function; the function resolves the order parties server-side, excludes the event actor,
and removes expired browser subscriptions.
