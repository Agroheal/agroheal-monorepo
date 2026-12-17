# Security and Payments Report — 17 December 2026

This report covers four things:

1. What the **super admin** is and how it works.
2. The two **member complaints** we investigated (James Hunjo and Jeremiah Zinsou).
3. A bigger problem those complaints led us to: **payments counted more than once in October**.
4. The **security holes** we found, and what was fixed.

At the end there is a **checklist of what you need to do**, in order.

---

## 1. Summary

- **Super admin.** There is no separate super admin login. A super admin signs in to the normal admin portal, and their profile `role` is `super_admin`. Until today, anyone signed in with one hard-coded email address was also treated as super admin. That was a backdoor, and it has been removed.
- **James Hunjo** paid 3 weekly Green Card instalments (₦4,000) that were never recorded, because of a bug with bank transfers. His plan wrongly shows "overdue". The bug is fixed in code, and a query to correct his record is ready.
- **Jeremiah Zinsou**'s farm slot payment *was* recorded. He actually has 4 slots, 2 of them by mistake (see point 3).
- **October duplicates.** Between 8 and 22 October, the old server marked **13 payments as paid 2–7 times each**. That created **25 free farm slots** and about **₦369,000 of revenue that was recorded but never received**. Sponsor commissions were **not** paid twice. It has not happened since 22 October.
- **Security holes.** We found and fixed 7 holes. The worst ones let a logged-in member give themselves free farm slots, credit their own wallet, or (for support staff) make anyone a super admin. All of them were tested on a copy of the database: they work before the fix and are blocked after it.

---

## 2. The super admin

### How someone becomes a super admin
- Their row in the `profiles` table has `role = 'super_admin'`. That is now the **only** way.
- Before today, the code also gave full super admin rights to anyone signed in as `developerelijah360@gmail.com`. Because **signup does not check that people own their email address**, anyone could register that address if it was free and become super admin. This has been removed from the website, the admin portal and the database.

### How to log in
- Use the normal admin portal login. There is no separate page.
- On 17 Dec the super admin account's email and password were changed in the Supabase SQL Editor. The new login email is `otulajafavour14@gmail.com`.

### What a super admin can do that an admin cannot

| Feature | Super admin | Admin |
|---|---|---|
| Give anyone any role, including admin and super admin | Yes | No |
| Settings → **Admin Permissions & Delegation** | Yes | Hidden |
| Edit platform economics (fees, reserves) | Yes | No |
| **Core Drivers Pool** page | Yes | Hidden |
| **Impersonate** a member (see the site as them) | Yes | No |
| Some Treasury actions | Yes (also Esther) | View only |
| Edit farm records when they are locked for audit | Yes | No |

**New database rule from today:** only a super admin can grant or remove the admin or super admin role. Admins can still give the lower roles (support, coordinator, reviewer, member).

### Other roles

| Role | What they can do |
|---|---|
| admin | Everything except platform settings and giving admin roles |
| reviewer | View treasury and export data (audit) |
| coordinator | Their own farm group only |
| support | Mostly read-only member directory |
| user / member / producer / ndc_operator | No admin portal access |

### Special accounts that are still email-based (please decide)
- `estherbola888@gmail.com` can give lower roles, has Treasury access and can override farm records. This is safe **only because that email is already registered**.
- `adetayobola299@gmail.com` gets farm-admin buttons on the group farm pages. **If this email is not registered, anyone could sign up with it and get them.** Check it with the query in the appendix (A1). If it is not registered, tell the developer to remove it.

---

## 3. Member complaints

### 3.1 James A. Hunjo (jameshunjo@gmail.com) — instalments not showing

- He is on the Green Card instalment plan: ₦2,000 first payment, then ₦1,000 a week for 13 weeks (₦15,000 in total).
- He sent 4 Flutterwave receipts:

| Date | Amount | Recorded? |
|---|---|---|
| 27 Nov | ₦2,000 | Yes |
| 2 Dec | ₦1,000 | **No** |
| 7 Dec | ₦1,500 | **No** |
| 9 Dec | ₦1,500 | **No** |

- **Cause.** Weekly payments were only recorded if the payment popup reported success back to the browser. With a **bank transfer**, members close the popup before the money arrives, so the payment was never recorded. No "pending" record was kept, so nothing could catch it later.
- Because the 2 Dec payment was lost, his plan went "overdue" and added a ₦500 late fee. That is why he then paid ₦1,500 twice.
- **Fixed in code.** Every weekly payment is now remembered *before* the popup opens. The app keeps retrying to record it: when the popup closes, a few minutes later, and every time the member opens the dashboard. The database also refuses to record the same payment twice.
- **His record still needs correcting by hand.** Use query A2 in the appendix. It records the 3 payments, removes the ₦500 late fee (he was only late because of our bug), and moves his plan forward. After it runs, his paid total is ₦6,000 and **he owes ₦9,000**.
  - Run it only after someone with Flutterwave access confirms the 3 payment references.
  - His sponsor's ₦5,000-milestone commission is paid by the server and is **not** triggered by this query. Check whether it gets paid on his next payment, or pay it by hand.

### 3.2 Jeremiah Daniel Zinsou (jerryzidan@gmail.com) — extra slot not showing
- He paid ₦5,000 for 1 Mushroom Village slot on 9 Dec. It **was** recorded, both the transaction and the slot. **No action is needed.**
- His ₦5,100 bank transfer was to Flutterwave's temporary checkout account, so it was the same payment: ₦5,000 plus a ₦100 fee.
- He has **4 active slots**. 2 of them come from the October duplicate problem (next section).

---

## 4. October duplicate payments

**What happened.** Members who opened checkout several times and paid once had **every** unpaid attempt marked "paid" by the old server's nightly reconciliation job, all against the same single payment. Each extra "paid" record also created a free farm slot.

| Member | Paid once | Recorded as paid | Free slots |
|---|---|---|---|
| sundayruth@gmail.com | ₦15,000 | 7 times | 6 |
| nnekaonyilo59@gmail.com | ₦15,000 | 4 times | 3 |
| queenanim68@gmail.com | ₦15,000 | 4 times | 3 |
| nathanieloluwafemialabi@gmail.com | ₦12,000 | 3 times | 2 |
| ogunfemi77@gmail.com | ₦12,000 | 3 times | 2 |
| maryamsfawaabubakar@gmail.com | ₦13,000 | 3 times | 2 |
| jerryzidan@gmail.com | ₦15,000 | 3 times | 2 |
| modupeodeleye1953@gmail.com | ₦12,000 | 2 times | 1 |
| femmaleye@gmail.com | ₦12,000 | 2 times | 1 |
| christyogwezi@gmail.com | ₦15,000 | 2 times | 1 |
| mishaelino@yahoo.co.uk | ₦15,000 | 2 times | 1 |
| wale.ismaila14@gmail.com | ₦15,000 | 2 times | 1 |
| adurababe16@gmail.com | ₦8,000 (starter pack) | 3 times | 0 |
| **Total** | | **40 records, 27 extra** | **25** |

**What it affected:**
- **25 free farm slots** were given out.
- **About ₦369,000** is counted as received in the `transactions` table but was never received. Reports that add up that table are overstated by this amount.

**What it did NOT affect:**
- **Sponsor commissions were paid only once per real payment.** This was checked under both reference formats the system has used.
- **The treasury pools** have no duplicate entries.

**Status:**
- It has not happened since 22 October.
- From today the **database itself refuses** to settle one gateway payment twice, or to create two slots for one transaction (see section 5, E).

**Decision needed from management:**
- **(a)** Let the members keep the 25 slots as goodwill, or
- **(b)** Remove the extra slots and tell each member why.

Either way, the duplicate records should be marked so reports stop counting the ₦369,000. Before removing anything, someone with Flutterwave access should confirm each member really paid only once.

---

## 5. Security holes found and fixed

All the database fixes are in **`supabase/sql/security_loopholes_2026_12_17.sql`**. They were tested on a throwaway copy of the database built to match prod. Every attack below **worked before** the fix and is **blocked after** it. Normal use still works after the fix: members checking out, the server settling a real payment, admins crediting slots and editing members, and the super admin granting roles.

| # | Hole | Who could exploit it | Fixed by |
|---|---|---|---|
| A | Anyone signed in with the hard-coded developer email was treated as admin and super admin (signup does not verify email ownership) | Anyone | Removed from the website, the admin portal and the database `is_admin()` |
| B | Any role the database counts as admin (on prod this may include **support**) could change **anyone's** role, including to super admin. Any admin could make others admin | Support staff, admins | Only admin/super_admin can change roles. Only a super admin can grant or remove admin or super admin |
| C | Members could edit their own profile **email** and permission flags. Core-driver bonuses are paid by matching the profile email, so copying a core driver's email would redirect their bonuses | Any member | Email, permission, verification, suspension and instalment columns are now locked for members |
| D1 | Members could insert **active farm slots**, **wallet credits**, subscriptions and instalment records directly from the browser | Any member | Members can no longer write these tables at all. Only the server and admins can |
| D2 | Members could create a checkout already marked **paid**, change a checkout's amount or status, or point their checkout at **someone else's payment reference** so the server would settle it with that person's money | Any member | Members can only create *pending* checkouts and set their own new reference once. References already in use are refused |
| D3 | The Mushroom Village and Other Payments pages marked payments "success" and created slots in the browser, trusting the popup | Any member | These pages now save the payment as **pending** with its reference. An admin confirms it and credits the slot |
| E | One gateway payment could be settled against many checkouts (the October problem). One transaction could create many slots. One instalment payment could be recorded twice | The old server | The database refuses all three, for everyone including the server |

**Status on prod:** `security_loopholes_2026_12_17.sql` was run on 17 Dec 2026, and all 7 verification checks returned `true`.

### F. Products on sale before their prices were approved
- **Problem.** The public "can view" rule and checkout only checked that a price existed. They never checked `price_status = 'approved'`. A product whose price was re-proposed (pending) or rejected stayed on sale. Admins and stall owners can read every product, so the marketplace pages also showed them unapproved products at ₦0.
- **Fix.** `supabase/sql/marketplace_price_approval_fix.sql` makes the public rule require approval, and patches the live checkout function to refuse unapproved products. In the app, the shared `isProductOnSale()` filter is now used on the marketplace list, stall pages and product pages. Tested on a copy of the database: before the fix, pending and rejected products could be seen and bought; after it, only approved ones can.
- **Side effect.** When a supplier proposes a new price, the product comes off sale until the admin approves it.

### App code changes (also in this update)
- **Weekly instalments** (dashboard popup and widget) are remembered and retried until recorded (section 3.1).
- **Dashboard**: the "recent checkouts" query asked for a column (`reference`) that does not exist on prod, so it always failed quietly. It is fixed.
- **Developer email** removed from every permission check in both apps.
- **Mushroom Village / Other Payments**: payments are recorded as pending, and members see a clear "we will confirm within 24 hours" message with their reference.

### What changes for staff
- Payments made on the **legacy Mushroom Village** and **Other Payments** pages now arrive as **pending**. An admin must check them in Flutterwave and credit the slot (Admin → Dashboard → Slot Creditor). Query A3 in the appendix lists them. **Check it daily** until these pages are moved to the new server.

---

## 6. Not fixed yet (known issues)

| Issue | Why it is not fixed here | Plan |
|---|---|---|
| The old server's reconciliation job matches payments wrongly | Its source code is not in our repository | The database now blocks the damage. Replace the job in the new server |
| The `support` role may still count as admin for *reading* data and some older admin rules | Removing it could break the support team's screens | Split into "view" and "change" permissions in the new server |
| The core-driver email list inside the bonus function | It is business data, not a login check | Move it to a table managed in the admin portal |
| Signup does not verify email ownership | It is a product decision | Turn on email confirmation in Supabase Auth, or verify in the new server |
| Repo SQL files and prod don't match (e.g. there is no `checkout` table on prod; some columns are different) | The repo was never synced with prod | Take a schema snapshot from prod into the repo |
| The wallet history page asks for columns that don't exist on prod, so slot purchases and other payments don't show there | Fixing it would show old payments as wallet credits, which would confuse members | Redesign the history in the new server |
| Prod is on the Supabase **free plan with no backups** | Plan or billing decision | Upgrade, or export a backup before big changes |

---

## 7. What you need to do, in order

1. **Make sure you are the super admin before anything else.** Run query A0. Your email must show with `role = super_admin`. If not, ask the developer before running step 2, or you will lock yourself out of the super admin screens.
2. **Run the security fix in the Supabase SQL Editor.**
   - Paste the whole of `supabase/sql/security_loopholes_2026_12_17.sql` and click Run.
   - The last result grid must show `ok = true` on every line.
   - Messages starting with "CHECK BY HAND" list functions that still contain an email address. Send that list to the developer.
3. **Deploy the website and admin portal** from the updated code, so the instalment retry and the pending-payment messages go live.
4. **Fix James Hunjo's record** with query A2, once the 3 Flutterwave references are confirmed.
5. **Management decides** what to do about the 25 duplicate slots (section 4).
6. **Check pending legacy payments daily** with query A3.
7. Check `adetayobola299@gmail.com` with query A1.

---

## Appendix — queries (run in the Supabase SQL Editor)

**A0. Who is super admin**
```sql
select u.email, p.role from auth.users u join public.profiles p on p.id = u.id
where p.role in ('super_admin', 'admin') order by p.role;
```

**A1. Are the special emails registered?**
```sql
select e.email, (u.id is not null) as registered
from (values ('developerelijah360@gmail.com'), ('estherbola888@gmail.com'), ('adetayobola299@gmail.com')) e(email)
left join auth.users u on lower(u.email) = e.email;
```

**A2. Correct James Hunjo's instalment plan** (only after the 3 references are confirmed)
```sql
begin;
insert into public.greencard_instalment_payments
  (plan_id, user_id, amount, principal_amount, overdue_charge_amount, payment_method, reference, balance_before, balance_after, created_at)
select p.id, p.user_id, v.amt, v.amt, 0, 'flutterwave', v.ref, v.before, v.after, v.paid_at
from public.greencard_instalment_plans p
cross join (values
  (1000.00, 'FLW_MANUAL_100004261202154948179403338117', 2000.00, 3000.00, timestamptz '2026-12-02 15:49+00'),
  (1500.00, 'FLW_MANUAL_100004261207061059179909743024', 3000.00, 4500.00, timestamptz '2026-12-07 06:10+00'),
  (1500.00, 'FLW_MANUAL_100004261209095132180159186066', 4500.00, 6000.00, timestamptz '2026-12-09 09:51+00')
) as v(amt, ref, before, after, paid_at)
where p.user_id = 'c0c965b4-faa3-4c9b-926f-661909b2914d'
  and not exists (select 1 from public.greencard_instalment_payments x where x.reference = v.ref);

update public.greencard_instalment_plans
set cumulative_paid = 6000.00, total_overdue_charges = 0, status = 'ACTIVE',
    current_week = 5, next_payment_due_date = timestamptz '2027-01-01 15:46:51+00', updated_at = now()
where user_id = 'c0c965b4-faa3-4c9b-926f-661909b2914d' and cumulative_paid = 2000.00;

update public.profiles set instalment_plan_status = 'ACTIVE'
where id = 'c0c965b4-faa3-4c9b-926f-661909b2914d';
commit;
```
This assumes the weekly schedule is ₦1,000 per week from 4 Dec, so 4 weeks paid makes the next payment due on 1 Jan 2027.

**A3. Legacy payments waiting for admin confirmation**
```sql
select o.created_at, p.email, p.full_name, o.payment_type, o.amount, o.slots, o.project_category, o.transaction_ref
from public.other_payments o join public.profiles p on p.id = o.user_id
where o.status = 'pending' and o.transaction_ref is not null
order by o.created_at desc;
```

**A4. Payments settled more than once (should only show the October cases)**
```sql
select count(*) as rows, sum(amount::numeric) as total, notes
from public.transactions
where notes ilike '%Gateway Ref:%'
group by notes having count(*) > 1 order by rows desc;
```
