# Green Card Marketplace — How It Works & How It Was Built

> A plain-language guide for explaining the Green Card Marketplace to partners,
> producers and buyers — plus a short technical summary of what was built.
>
> Source spec: [`prd.md`](../prd.md) · Build plan/tracker: [`MARKETPLACE.md`](./MARKETPLACE.md)

---

## 1. What it is

The Green Card Marketplace is **not** an ordinary online food shop. It is a
**Producer–Consumer superstructure**: it connects organized consumer
neighbourhoods and group farms directly to individual farmers and food
processors, so production is organized around real demand, middlemen are cut
out, and the supply chain stays transparent and traceable.

Every listing is one of two quality tiers:

- **Green Card Organic** — organically produced, traceable to the farm, and the
  producer meets Green Card organic standards.
- **Green Card Verified** — authentic, traceable, quality-assured food (e.g.
  palm oil, honey, spices) from credible producers who are verified but not yet
  certified organic. Always labelled *Verified*, never *Organic*.

---

## 2. Who is who

| Role | What they do |
|------|--------------|
| **Buyer / Consumer** | Browses the storefront, places bulk orders, pays 10% upfront. |
| **Producer** | Individual farmer, group farm or processor. Runs an online **stall**, lists products. |
| **NDC Operator** | Runs a **Neighbourhood Distribution Centre** — receives goods, verifies the delivery, releases escrow to the producer. |
| **Admin** | Verifies stalls, moderates products, oversees orders and can force-release/refund escrow. |

---

## 3. How a buyer sees it (no account needed)

This is the key point: **anyone can see the products without signing up.**

The storefront lives at `/marketplace`. It is a **public page** — no login, no
Green Card, no subscription required to browse. Buyers can:

1. Open `/marketplace` and see all *verified* stalls and *active* listings.
2. Search by produce, category or farm name.
3. Filter by tier (**Organic** / **Verified**) and by state.
4. Open a product (`/marketplace/product/:slug`) or a producer's stall
   (`/marketplace/stall/:slug`) to see the profile, location, verification info
   and standards uploads.

Only **buying** requires an account (a buyer has to sign in to place and pay for
an order — that is normal and expected for any checkout). So the "must be a
user" limitation applies **only to checkout**, never to viewing.

> **Current gap:** the public site header does **not** have a "Marketplace" link
> yet, so today people reach it only by typing `/marketplace` directly. Adding a
> header link is a small pending item (see §8).

---

## 4. How buying works (the escrow flow)

The marketplace protects both sides with **escrow**, coordinated by an NDC:

1. Buyer adds produce to a cart (one stall per order) and checks out.
2. Buyer pays **10% upfront** via Flutterwave (TEST card while testing).
   - The order moves to `paid` and a `HOLD` escrow entry is written.
3. The goods reach the **NDC**, whose operator verifies the delivery.
4. On verification the NDC **releases escrow**: the remaining **90%** is credited
   to the producer's wallet, plus a `MARKETPLACE_SALE` ledger credit.
   - The order moves to `completed`.
5. If something is wrong, an **admin can refund** — the held amount goes back to
   the buyer, the order becomes `cancelled`.

> The 10% / 90% split is the working assumption from the pitch notes; it is
> flagged for final sign-off in [`MARKETPLACE.md` §7](./MARKETPLACE.md#7-open-questions--verification-needed).

Every money movement is **backend-validated and idempotent** — deterministic
references (`MKT-ESC-HOLD-…`, `MKT-ESC-REL-…`, `MKT-ESC-REF-…`) guarantee an order
can never be paid, released or refunded twice.

---

## 5. How a producer gets in

1. Sign in → **Dashboard → Marketplace → Become a Producer** to create a stall
   (type, name, location, tier, bio).
2. **Dashboard → Marketplace → My Stall** to add products (name, price, unit,
   quantity, harvest schedule, images) and upload production/processing standards.
3. An **admin verifies** the stall. Until then it is not shown publicly, and
   products only appear once set to `active`.
4. Once verified, the stall and its active products appear on `/marketplace`.

---

## 6. How it was built (technical summary)

An **additive** marketplace domain inside the existing AgroHeal monorepo — it
reuses the current auth, wallet/ledger, admin and role infrastructure instead of
replacing it.

**Stack**

- **Frontend:** React 19 + Vite + TypeScript, Tailwind + shadcn/ui.
  - Storefront + member/producer experience in `apps/web`.
  - Oversight console in `apps/admin`.
- **State:** a single Zustand store `apps/web/src/store/useMarketplaceStore.ts`
  (browse, my-stall, products, standards, cart, orders).
- **Backend (server-side, trusted):** **Supabase** — Postgres (schema + RLS +
  `SECURITY DEFINER` RPCs) and one **Edge Function** for payment verification.
  No dependency on the separate `agroheal-server` Express repo.
- **Payments:** Flutterwave (Paystack deprecated). The Flutterwave **secret**
  lives only in the Edge Function; the browser only holds the public key.

**Design principle:** the client never decides money. Order totals, the 10%
upfront and the 90% release are all computed server-side in the database.

---

## 7. What runs on Supabase

You apply these files in the Supabase SQL Editor, and deploy the one function:

| File / function | What it does |
|-----------------|--------------|
| [`supabase/sql/marketplace_schema.sql`](../supabase/sql/marketplace_schema.sql) | Creates the **8 marketplace tables**, indexes, RLS policies and the **5 RPCs**. |
| [`supabase/functions/marketplace-verify-payment/index.ts`](../supabase/functions/marketplace-verify-payment/index.ts) | Verifies the Flutterwave upfront payment, then confirms the order (`paid`) and writes the escrow `HOLD`. Deploy with the **TEST** `FLUTTERWAVE_SECRET_KEY`. |

**Tables:** `marketplace_stalls`, `marketplace_stall_standards`,
`marketplace_products`, `ndc_centres`, `marketplace_orders`,
`marketplace_order_items`, `marketplace_escrow_ledger`, `marketplace_deliveries`.

**RPCs (all server-side, atomic, idempotent):**

- `marketplace_create_order` — creates the order + items, computes totals, parks escrow.
- `marketplace_confirm_upfront` — records the 10% payment → `paid`.
- `marketplace_release_escrow` — NDC release → 90% to producer → `completed`.
- `marketplace_refund_escrow` — admin refund → held amount back to buyer.
- `marketplace_set_stall_verification` — admin verifies a stall + assigns tier.

Security: **RLS** ensures a producer only manages their own stall/products, a
buyer only sees their own orders, an NDC operator is scoped to their centre, and
admins have full access.

---

## 8. Where things live

**Public storefront (no login):** `apps/web`
- `/marketplace` — browse
- `/marketplace/product/:slug` — product detail
- `/marketplace/stall/:slug` — producer stall

**Member dashboard (login):** `apps/web` → `/dashboard/marketplace/*`
- `become-producer`, `my-stall`, `cart`, `checkout`, `orders`, `ndc`

**Admin console (login):** `apps/admin`
- `/marketplace/stalls`, `/marketplace/products`, `/marketplace/orders`, `/marketplace/ndc`

**Wiring:**
- Web routes: [`apps/web/src/routes/appRouter.tsx`](../apps/web/src/routes/appRouter.tsx)
- Web sidebar: [`apps/web/src/components/layout/DashboardLayout.tsx`](../apps/web/src/components/layout/DashboardLayout.tsx)

---

## 9. How to run & see it locally

```bash
yarn install      # install dependencies
yarn dev          # starts web (5174) + admin (5175)
```

Then open:

- **Storefront:** http://localhost:5174/marketplace
- **Producer (add products):** http://localhost:5174/dashboard/marketplace/my-stall
- **Admin:** http://localhost:5175

Test accounts (password `Test1234!`, on the isolated **test** Supabase project):

| Account | Use |
|---------|-----|
| `buyer@test.local` | Browse + place an order |
| `producer@test.local` | Manage the stall + products |
| `ndc@test.local` | Verify delivery + release escrow |
| `admin@test.local` | Verify stalls, oversee orders |

> The test project is separate from production on purpose — nothing built here
> ever touches the live database or real money. See
> [`MARKETPLACE.md` §8.1](./MARKETPLACE.md#81-test-against-a-dedicated-test-project-never-the-live-db).

---

## 10. What is still pending

- **Public header link** to `/marketplace` on the marketing site (so buyers find it without the direct URL).
- **Browser end-to-end payment test** with a real Flutterwave **TEST** card (needs `VITE_FLUTTERWAVE_PUBLIC_KEY` + the Edge Function deployed with a TEST secret).
- **Confirm the escrow split** (10% / 90%) against the final signed spec.
- **Apply the migration to DEV → PROD** (explicit go required).
