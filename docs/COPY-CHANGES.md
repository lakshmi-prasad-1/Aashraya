# Page-level copy and layout changes

Work list for the page pass. Rules and components: `docs/DESIGN-RULES.md`, `src/lib/status.ts`, `src/components/*`.
Line numbers are from before the pass and will have moved; search by the quoted text.

## Wording (replace the quoted text, or delete the line where it says delete)

Dashboard (`o/[slug]/dashboard/page.tsx`)
- "Monthly pulse" / "Resident movement and open requests" -> "This month" / "Move-ins, move-outs and beds"
- "Receivables snapshot as of today" -> "Unpaid rent as on today"
- "Useful for UPI, bank, and cash reconciliation" -> "How rent was paid"
- "Cash inflow channels and cost drivers for {month}." -> "How you were paid and where money went"
- "Live bed availability, resident plans, and monthly movement." -> delete
- "Items that need direct follow-up from the team." -> "Who to follow up with"
- "Click a resident to view dues or record a payment" -> "Tap a name to see dues or record a payment"
- "Need the row-level detail behind a number? Open reports and download it as a spreadsheet." -> "Need the full list? Open Reports and download it for Excel."
- "Building performance" -> "Buildings compared"; its hint -> "Tap a building to see only that building."
- StatCard "Billed" -> "Rent due this month"; "Unpaid dues" -> "Unpaid"; "Exp ... Sal ..." -> "Expenses ... Salaries ..."; drop "cash margin %" and "avg per occupied bed"
- "Upcoming" -> "Not yet due"; "Move-ins" -> "Joined"; "Move-outs" -> "Left"; "Open issues"/"All issues" -> "Open complaints"/"All complaints"
- Remove the "N overdue"/"All clear" pill next to the number just below it; occupancy % pill -> plain text; "{n}d overdue" pill -> plain "34 days"; priority pill only for urgent/high; per-building "N open" pill -> plain number; "Clear building filter x" chip -> text link "Show all buildings"
- Cut the page from ~12 panels to: 4 stat cards, Unpaid list ("Who to follow up with" with Record payment + WhatsApp on each row), Beds, Open complaints, 12-month trend. Move payment-method, spending breakdown, residents-by-plan and building comparison to a collapsed "More detail" Disclosure (do not delete the data). Replace donuts with plain rows ("UPI ₹40,000 · Cash ₹12,000") or a single stacked bar. Add a "Record payment" button in the PageHeader actions (links to the residents page with the search box focused: `/o/{slug}/residents`).

Fees (`fees/page.tsx`): "What is owed, who to follow up with, and the fee plans you can assign." -> "Rent due, overdue, and fee plans"; "Nothing is overdue. 🎉" -> "No overdue rent."; "Advance credit held" -> "Paid in advance"; WhatsApp link -> 40px outlined button "Remind on WhatsApp"; add "Record payment" link per overdue row; "no phone" -> muted "No phone"; add sort control (oldest due / highest amount).
Reports: "Pick a report, check it on screen, then download it as a spreadsheet (CSV opens in Excel and Google Sheets)." -> "Pick a report. Download it for Excel."; "(shows the situation today; the dates above do not apply)" -> "Shows today's position. Dates do not apply."
Expenses: "Bills, recurring costs, and automatic payroll totals for {month}." -> "Bills and monthly costs for {Month Year}"; months shown with `formatMonth`; add a category filter and a text search (title/vendor) done in the query; labels "Amount (₹)" not "Amount (INR)".
Staff: "Manage staff profiles, pay rates, advances, and monthly payroll." -> "Staff, salaries and advances"; "Salaries paid here count automatically in Expenses without double entry." -> "Salaries paid here are added to Expenses."; "Go" -> "Show"; months via `formatMonth`; "Gross (INR)" -> "Salary (₹)"; "Paid ₹X"/"Unpaid" chips -> plain coloured text; bulk "Pay this month's salaries" needs a confirm that states the count and the total.
Search: "Find a resident, complaint, staff member, receipt, expense or building." -> "Search residents, staff, receipts and more"; delete "You only see results from buildings and areas you have access to."
Activity: "Who did what, and when. This record is written by the database itself and cannot be edited or hidden." -> "Who did what, and when. Cannot be edited."; remove the group `Badge` on every row; show real dates with `formatDate`; use the shared `Pagination`.
Roles: "Decide what each kind of team member can do. A person only sees the buildings you give them, whatever their role." -> "What each role can do. People only see buildings you give them."
Complaints: "{n} still open. Track every maintenance issue from the first report to the fix." -> "{n} open"; "Great news, everything is sorted." -> "No open complaints."; the "Complaints are never deleted..." card -> one muted line under the Timeline heading; keep one pill (status) per row, priority only as red text when high/urgent, "By resident" as muted text; "Update" button -> "Save status"; "Cost of the repair (INR)" -> "Repair cost (₹)".
Notifications: drop the "New" pill (keep the tint and bold title).
Resident portal (`me/page.tsx`): delete the hints "What has been charged to you.", "Files your property has shared with you.", "Updates shared by your property team.", "You can only see your own information here."; "Coming up" -> "Not yet due"; "Pay ₹5,000"/"Overdue ₹5,000" pill -> plain right-aligned amount with a small red "Overdue"; request status words capitalised ("Pending", "Approved", "Declined"); "Send complaint" -> "Raise complaint"; "Your fees" -> "Rent due"; nav/page/portal all say "Room change requests".
Resident page: "Optional. Lets the resident sign in to see their own fees, receipts and complaints, and raise complaints. They never see anyone else's information." -> "Optional. Lets the resident see their own fees and receipts and raise complaints."; "Advance" -> "Paid in advance"; "Owes" stays; remove the "Staying" pill (show only a muted "Left {date}" when left); status chip per due row only for Overdue and Part paid, "Paid" is plain grey text; plan Active/Ended chip -> plain text; "Reversed: reason" red chips -> muted "Reversed" with the reason on the next line; "Adjust"/"Reverse"/"Void" summary links -> SmallButton-style (min 40px); add a prominent "Record payment" button in the header that scrolls to `#payments`; add `id="payments"` on the payments section; collapse "ID documents" and "Resident login" by default; move Check out into a "More" Disclosure at the top right instead of a full red section; in-page section links (Details, Bed, Money, Documents).
Settings: "Decide who gets what. A 'Food only' person never needs a bed; a 'Stay only' person is simply never charged a food fee unless you assign one." -> "Types decide whether a resident gets a bed, food, or both."; the 3-sentence portal paragraph -> "Choose what residents can see and edit in their login."; "Accommodation" -> "Bed"; add a "PG details" block (name, address, city, UPI ID) only if the columns already exist (check database.types.ts), otherwise skip.
Import: 60-word subtitle -> "Fill the template, save as CSV, upload. We check every row first. Nothing is saved until you press Import."
Team: role chip + "Disabled" chip stacked -> role as plain text and "Disabled" as red text; the temporary-password field needs a visible label "New temporary password"; the login role named "Staff" is shown as "Staff login" in the UI only.
Buildings home (`o/[slug]/page.tsx`): "Get started" box: title "Set up your PG", text "Do these in order.", remove the gradient; building code pill -> grey text after the name; the three identical grey stat boxes per building -> one line "62 of 80 beds · 12 residents owe".
Building detail: remove ✕ glyph buttons (areas) -> "Remove" text button with aria-label; bed chips become >=40px squares with the bed label and the resident name stacked; occupied = solid tone, vacant = outline.
Receipts: add "Send receipt on WhatsApp" next to Download PDF (use `src/lib/whatsapp.ts`, add a receipt message builder there if absent).
L0 (`app/l0/**`): "Suspend" organization needs a confirm ("Suspend {org}? Nobody in it can sign in.").
All pages: raw `dbError(error)` after "Could not load ..." -> "Could not load X. Please refresh." (log the detail with console.error on the server).

## Layout/behaviour rules for every page
- Every route gets `export const metadata = { title: "..." }` (the template adds " · Aashraya"). Dynamic pages (resident, staff, complaint, building) use `generateMetadata` only if the name is already loaded cheaply; otherwise a static title ("Resident", "Staff member", ...).
- Back links: use `PageHeader back=` everywhere, no hand-made "← Residents" links.
- Older pages (staff, expenses, settings, team, requests, new resident, new building, building detail, resident detail, receipts) move to `PageHeader` + `Card`.
- Tables with more than 4 columns show stacked rows below `sm` (hide columns with `hidden sm:table-cell`, show the key facts under the name).
- Phone numbers are `tel:` links; show the phone under the name on mobile in the resident list.
- Money labels "Amount (₹)"; months `formatMonth`; dates `formatDate`; no emoji, no em dashes in UI text, no exclamation marks.
- Buttons: Add = create, Save = edit, Record = money only, Show = filters. "Go", "Filter", "Apply filters", "Search" buttons become "Show" (keep "Search" only on the global search box placeholder).
- Never sum rows in the page; use SQL totals.
