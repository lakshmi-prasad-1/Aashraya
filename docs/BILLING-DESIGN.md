# Billing: what is configurable, and why

Rule of thumb: the software must not decide how a PG charges. Rent amount, how often, when the period starts, when it is due,
what happens in the first and last period, all belong to the organization, can differ per building, and can be overridden per
resident. Defaults only exist so a new organization works on day one; they are never hidden assumptions.

## Where the rules live (most specific wins)

1. **Resident fee** (what was agreed with this person, saved with the fee so later changes never rewrite history)
2. **Fee plan** (amount, and optionally its own cycle: "every 3 months", "one time")
3. **Building billing rule** (this building's way of charging)
4. **Organization billing rule** (the default for all buildings)
5. **System default**: every 1 month, from the joining date, due on the first day of each period, full first period, full last period, and the next bill is added 7 days before its period starts (none for a period that starts on or after the leaving date). How a fee is charged (one time, monthly, yearly) is never guessed: the person adding it must choose.

## Scenarios used to design and test it (the QA)

| # | Real situation | What it needs | Rule that covers it |
|---|---|---|---|
| 1 | Rent for the calendar month, due on the 5th | Periods aligned to the 1st, due on day 5 | anchor `calendar`, `due_day_of_month = 5` |
| 2 | Resident joins on the 17th of a calendar-month PG | First period is part of a month: charge all, charge by days, or start next month | `first_period` = full / prorate / free |
| 3 | Rent runs 17th to 16th (anniversary), due 3 days before | Periods start on the joining date, negative offset | anchor `start_date`, offset -3 |
| 4 | Food or electricity billed after use, due 7 days after month end | Deadline measured from the end of the period | `due_basis = period_end`, offset 7 |
| 5 | Short-stay hostel charged per day or per week | Cycles shorter than a month | `cycle_unit` day / week |
| 6 | Students pay per semester or per year upfront | Cycles longer than a month | every 6 months, every 1 year |
| 7 | Boys PG is due on the 1st, Ladies PG on the 10th, different rent | Rules per building | building billing rule |
| 8 | One resident negotiated a different day or amount | Per-resident override | options on the resident fee |
| 9 | Rent never "ends": it continues until the resident leaves | Dues created automatically as time passes | `auto_extend_days` (daily job) |
| 10 | Resident leaves on the 12th of a month | Last period charged in full, or only the days stayed | `checkout_rule` = full_period / prorate |
| 11 | Joining date on the 31st with monthly cycle | Month-end dates must stay stable (Jan 31, Feb 28, Mar 31) | every period is computed from the start date, never from the previous period |
| 12 | A due date that falls before the person even joined | Must not be born overdue | on the first period a "day of month" deadline is never earlier than the joining date |
| 13 | Currency, time zone | Differ per organization | organization settings (labels no longer assume one currency) |

## Decisions and reasons

- **A rule is a full row, not field-by-field inheritance.** A building either follows the organization rule or has its own complete rule. Mixed inheritance is hard to read ("which day applies here?") and was the main source of mistakes in earlier designs.
- **The resolved rule is copied onto the fee when it is assigned.** Money rows never change (project rule), so changing a building rule affects new fees only; existing fees keep their terms until the owner ends and re-adds them.
- **"Deadline" is one concept.** There is no separate grace period: the deadline itself can be set to "5th" or "7 days after period end". One date per due means every overdue check in the app (dashboard, reminders, portal, reports) keeps working unchanged.
- **First-period proration is chosen by the owner**, because PGs differ and an automatic guess either overcharges or leaks revenue. Proration is by days actually covered.
- **Last-period proration waives the unused days** through a normal adjustment (visible, reversible), and never more than is still owed.
- **Automatic late fees are not built.** Charging a penalty without a person deciding is legally and socially sensitive; the owner adds a penalty adjustment as before.
- **Salaries stay monthly.** Salary has no "due date" or cycle in this system; it records a payment per month. Weekly wages would be a separate feature.
- **Reporting months stay calendar months** (dashboard month picker). That is how an owner reads a month, independent of how each resident is billed.

## How periods are computed (single source of truth: the database)

For term number `k` (0, 1, 2, ...), with start date `S`:

- anchor `start_date`: period starts at `S + k cycles`, ends the day before the next one.
- anchor `calendar` (month/year cycles only): periods start on the 1st of a month, counted from the month of `S`; if `S` is not the 1st, term 0 is a part period from `S` to the end of that first period.
- one-time fee: a single due starting at `S`.
- due date: basis date (period start or period end) plus offset days, or the chosen day of the month (optionally N months later), clamped to the month length.

`preview_billing()` returns these dates without saving anything; the settings page uses it so owners can see exactly what a rule does before saving.
