# AgroHeal — What We Found and Fixed (17 December 2026)

*This is the short, plain version. The technical version is in `SECURITY_AND_PAYMENTS_REPORT_2026-12-17.md`, for the developers.*

---

## In one minute

- Two members complained that their payments were not showing. We checked both.
- While checking, we found that **some payments in October were counted more than once**, and that **there were several ways people could cheat the system**.
- We have **closed all the cheating routes** and **stopped payments from being counted twice**.
- A few things still need **a decision from management** (listed at the end).

---

## 1. The two member complaints

### James Hunjo — "my weekly payments are not showing"
- He paid 4 times: ₦2,000, ₦1,000, ₦1,500 and ₦1,500.
- Only the first payment was recorded. **The other 3 (₦4,000) were lost** by a fault in our system. It happened when members paid by **bank transfer** and closed the payment window before the money arrived.
- Because of this, the system wrongly said he was late and charged him a ₦500 late fee.
- **What we did:**
  - We fixed the fault, so new bank-transfer payments are no longer lost.
  - We prepared a correction for his account: his 3 payments will be added and the late fee removed. He will then owe **₦9,000**.
  - **We are waiting for finance to confirm the 3 payments in Flutterwave before applying it.**

### Jeremiah Zinsou — "my extra farm slot is not showing"
- His payment **was received and his slot was created**. Nothing is missing.
- He actually has **2 more slots than he paid for**, because of the October problem below.

---

## 2. The October problem — payments counted more than once

- Between **8 and 22 October**, when a member tried to pay several times but only paid once, the old system **counted every attempt as a payment**.
- **13 members** were affected.

| | |
|---|---|
| Free farm slots given out by mistake | **25** |
| Money the records say we received, but we did not | **about ₦369,000** |
| Commissions paid twice to sponsors | **None** ✅ |

- It has **not happened since 22 October**, and the system now **blocks it completely**.
- The list of the 13 members is in the technical report.

**Management needs to decide:** let these members keep the extra slots, or remove them and explain to each member.

---

## 3. The cheating routes we closed

Anyone who knew how could have done these things. **All of them are now blocked**, and each one was tested.

1. **Becoming the super admin.** Anyone who signed up with one particular email address became the super admin, with full control of the platform. **Closed.**
2. **Support staff making themselves (or anyone) super admin.** **Closed.** Now only the super admin can make someone an admin.
3. **Giving themselves free farm slots** without paying. **Closed.**
4. **Adding money to their own wallet.** **Closed.**
5. **Marking their own payment as "paid"** without paying, or using someone else's payment. **Closed.**
6. **Collecting another person's bonuses** by copying that person's email onto their own profile. **Closed.**
7. **Marketplace products going on sale before the admin approved the price.** Products whose price was still waiting for approval, or had been rejected, could still be seen and bought. **Closed:** now a product goes on sale only after the admin approves its prices.

---

## 4. What changes for staff

- **Legacy farm payments.** Payments made on the old "Mushroom Village" and "Other Payments" pages now arrive as **"waiting for confirmation"**. A staff member must check each one in Flutterwave and then add the slot in the admin portal. **Please check these every day.**
- **Marketplace prices.** If a supplier changes their price, the product **comes off sale until the admin approves the new price**. Please approve new prices quickly so products don't stay hidden.
- **Giving roles.** Only the **super admin** can make someone an admin or super admin. Admins can still give the other roles (support, coordinator and so on).

---

## 5. Who the super admin is

- The super admin is the top account on the platform. They log in through the **normal admin login**; there is no separate page.
- They can do everything an admin can, plus: give admin roles, change platform settings, view the Core Drivers page, and "view as" any member to help them.
- The super admin login was moved to a new email and password on 17 December.

---

## 6. Decisions needed from management

| # | Decision |
|---|---|
| 1 | Keep or remove the **25 extra farm slots** from October |
| 2 | Finance to **confirm James Hunjo's 3 payments** in Flutterwave |
| 3 | Confirm whether the email **adetayobola299@gmail.com** belongs to a real staff member. If not, we will remove its special access |
| 4 | **Backups.** The database is on a free plan with **no backups**. If something goes wrong, data cannot be recovered. We recommend upgrading |
