# Aashraya: owner's guide

A short guide for PG and hostel owners and managers. No technical knowledge needed.

## First sign-in
Your administrator gives you a **login ID** (often your phone number) and a **temporary password**. The first time you sign in you choose your own password.
If you forget it, ask your administrator (or the owner) to reset it. There is no email or SMS involved.
After 5 wrong passwords in a row the login is locked for 15 minutes.

## Set up in 3 steps (the "Get started" box on the Buildings page)
1. **Add a building.** Say how many floors, rooms and beds it has. Every floor and room can be different, and you can rename, add or remove anything later.
2. **Add your residents.** One by one (Residents → Add resident), or import a spreadsheet (Residents → Import from CSV). The import checks every row first and shows you the problems. Nothing is saved until you press Import.
3. **Record the first payment.** Open a resident, add a fee and choose how it is charged: **Total fee (one time)**, every month, every 3 or 6 months, or every year. The form tells you what that means in money. Then record what they paid. A total can be paid in parts.

## Everyday tasks
| I want to... | Go to |
|---|---|
| See how the business is doing | **Dashboard**: collected, billed, spent, net cash, overdue ageing, occupancy |
| Record a payment and give a receipt | **Residents** → the resident → Payments → Record payment → Open receipt → **Download PDF** |
| Remind someone who has not paid | The resident page or **Fees** → **WhatsApp**. It opens WhatsApp with the message typed; you press Send |
| Move a resident to another room or building | The resident → Bed and stay → **Move to another room or building**. Choose the bed and what happens to the rent; you see the exact amounts before you save. A later date plans the move |
| Change the rent without moving | The resident → Rent and fees → **Change a fee** |
| Set where residents pay (UPI ID, QR code, phone number, bank) | **Payment methods** in the menu. The ones under "All buildings" are for everyone; each building can add its own, or show only its own |
| Choose what residents must send with a payment | **Payment methods** → Edit → **What residents must send**. Set the screenshot to Mandatory, Optional or Don't ask, and add your own questions. Tick **Mandatory** on the ones they cannot skip |
| Check a payment a resident sent | **Payments to check** in the menu. Find the UTR in your bank or UPI app first, then **Approve** or **Reject** (with a reason). It counts as paid only after you approve |
| Undo an approved payment | The resident → Payments → **Reverse** on its receipt |
| Correct a fee saved the wrong way (a total saved as "every month") | The resident → Rent and fees → **Charged wrongly?** Payments stay as they are |
| Two residents exchange beds | The resident → Bed and stay → **Swap beds** |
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

## Bookings and staying longer
- **Adding someone with money:** on "Add resident" you can also tick rent, security deposit and payment received. Everything is saved together. If someone pays more than is due, the rest is kept as an advance and pays the next months by itself.
- **Resident photo:** choose or take a photo on "Add resident", or later on the resident's page under Details, "Add photo". It shows in the residents list and on their page. Only staff who can see that resident can see the photo.
- **Reserving a bed:** People, Reservations, "Reserve a bed". Only beds that are free for those dates are offered. A bed someone lives in can be reserved from the day they leave, so record their leaving date first.
- **On arrival:** press "Arrived: add as resident". They get the reserved bed, and the token becomes their first payment.
- **If they do not come:** the bed is freed after the hold days. If a token was paid, choose whether it was given back or kept.
- **Staying longer:** open the resident, "Stay period", "Extend stay". Choose the new end date, the same or another bed, and a new rent if it changes. Months already paid keep the old rent. A move planned for later happens by itself on that day.
- **Residents can ask too:** from their own login, Requests, "Stay longer". You approve or decline it. This follows the "Room/bed change requests" switch in Settings.
- **You are reminded** 30 and 7 days before a stay ends, when it has ended, and the day before someone arrives.

## Mess menu (food)

Open **Mess menu** in the menu. The first time, tap **Create the menu**: it starts with Breakfast, Lunch, Snacks and Dinner.

- **Meals and timings:** rename, add or remove meals and set any times. A meal can end after midnight.
- **Weekly menu:** what is usually served on each weekday. "Use the same food on" copies a day to other days.
- **Change for one day:** food not available, a special dish, another time, or no meal at all. Use **Change for this day** and add a note if you like. The usual menu is back the next day by itself. You can plan changes up to 90 days ahead.
- **One building:** pick the building at the top. A change made there is only for that building. If its food is always different, tap **Give this building its own menu**; it starts as a copy of the shared one.
- **Residents** see today's food on their Home page and the next 7 days under Food. Anything changed is marked, with the usual food shown below it. To hide it, turn off "Food menu" in Settings.
- **Who can change it:** the owner, and roles with "Set the food menu and meal times" (managers have it). A manager can change only their own buildings. The shared menu needs access to every building, because it changes the food for all of them.

## Deleting things (what is allowed, and why)
- **Building:** "Archive building" (Buildings, open the building, Edit building) removes it with all its floors, rooms and beds in one step. It is refused while any resident is still staying there, and the message says how many. Check them out first (or delete them if they were added by mistake). Past residents and their records are kept, and nobody can be added to an archived building.
- **Resident:** "Delete resident" (bottom of the resident page) is only for someone added by mistake. It is refused if the person has any fees, payments or complaints, so history is never lost. Check them out instead. When it is allowed it also removes their documents and their login.
- **Utility bill:** "Cancel this bill" (Utility bills page) waives what is still owed for it. It is refused while anyone has paid towards it: reverse that payment first. You can then enter the corrected bill for the same period.
- **Enquiry:** "Delete" removes a mistaken enquiry. One that became a resident is kept.
- **Money, expenses and salaries** are never deleted: they are reversed or voided with a reason (see above).
- **Floors, rooms, beds, fee plans, categories and similar lists** are archived, not erased: they disappear from the lists, but anything that already used them keeps working.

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

