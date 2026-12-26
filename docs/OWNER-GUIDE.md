# Aashraya: owner's guide

A short guide for PG and hostel owners and managers. No technical knowledge needed.

## First sign-in
Your administrator gives you a **login ID** (often your phone number) and a **temporary password**. The first time you sign in you choose your own password.
If you forget it, ask your administrator (or the owner) to reset it. There is no email or SMS involved.
After 5 wrong passwords in a row the login is locked for 15 minutes.

## Set up in 3 steps (the "Get started" box on the Buildings page)
1. **Add a building.** Say how many floors, rooms and beds it has. Every floor and room can be different, and you can rename, add or remove anything later.
2. **Add your residents.** One by one (Residents → Add resident), or import a spreadsheet (Residents → Import from CSV). The import checks every row first and shows you the problems. Nothing is saved until you press Import.
3. **Record the first payment.** Open a resident, add a fee (monthly, yearly, any number of months), then record what they paid.

## Everyday tasks
| I want to... | Go to |
|---|---|
| See how the business is doing | **Dashboard**: collected, billed, spent, net cash, overdue ageing, occupancy |
| Record a payment and give a receipt | **Residents** → the resident → Payments → Record payment → Open receipt → **Download PDF** |
| Remind someone who has not paid | The resident page or **Fees** → **WhatsApp**. It opens WhatsApp with the message typed; you press Send |
| Move a resident to another bed | The resident → Bed and stay → Move to another bed |
| Check someone out | The resident → Check out. It stops fees for months not yet started and refuses if dues are unpaid unless you waive them with a reason |
| Pay staff salaries | **Staff** → Pay this month's salaries (advances are recovered automatically) |
| Record a bill or expense | **Expenses** → Record an expense (attach the bill photo or PDF) |
| Handle a complaint | **Complaints** → open it → assign someone → update the status → add the cost |
| Give a resident their own login | The resident → Resident login |
| Download data for Excel | **Reports** → pick a report → Download CSV |
| See which building makes money | **Reports** → **Profit by building** (money collected minus money spent; salaries and shared costs on one line) |
| Note down someone who asked about a bed | **Enquiries** → Add an enquiry. Set a follow-up date, and press **Add as resident** when they join |
| A resident says they will leave | The resident → **More** → Notice to leave. You are reminded 3 days before; then check them out |
| Split the electricity or water bill | **Utility bills**: enter the bill, check who pays what, confirm. Each resident gets their share as a due |
| Put your phone number, address and UPI ID on receipts | **Settings** → Organization |
| Use it like an app on my phone | See **docs/INSTALL-ON-PHONE.md** (Chrome: Install app. iPhone: Share → Add to Home Screen) |

## Rules that keep your numbers right
- **Nothing is deleted or silently edited.** A wrong payment is *reversed* (with a reason) and re-entered. A wrong expense is *voided* and re-entered. Fees are corrected with a discount, waiver or penalty. Every change is recorded with who did it and when.
- **Balances are never typed in.** They are always calculated from payments and dues, so they cannot drift.
- **Deposits are not income.** They are tracked separately and shown as "held".
- **One bed, one person.** The system will not let two residents be in one bed at the same time.
- **Net cash** on the dashboard is money collected minus money spent. "Billed" is shown beside it because not everything billed has been paid yet.

## Who can see what
- **Owner**: everything, in every building.
- **Manager / staff**: only the buildings you give them, and only the screens their role allows (Team → access).
- **Resident**: only their own fees, receipts and complaints, on the page they reach after signing in. They can never see another resident or any other part of the business.

## If something looks wrong
Do not worry about breaking anything: all changes are reversible and logged. Tell your administrator what you were doing and what you expected.

## Billing rules (how and when rent is charged)

Open **Billing rules** (under Money). There you decide, for the whole organization and, if a building charges differently, for that building:

- **How often**: every N days, weeks, months or years.
- **When each period starts**: on the joining date (17th to 16th), or on the 1st of each month.
- **If someone joins part-way through a month** (calendar months only): charge the full amount, charge only the days left, or charge nothing until the next period.
- **Deadline to pay**: a number of days after (or before) the period starts or ends, or a day of the month such as the 5th.
- **When a resident leaves part-way through a period**: charge the whole period, or only the days stayed.
- **Keep adding the next period automatically** until the resident leaves.

The page shows a table of the exact periods, amounts and deadlines before you save. A rule applies to fees you add after saving; fees already added keep the terms they were given. When you add a fee to a resident you can still choose different terms for that one fee. Currency and time zone are set under Settings, Organization.

