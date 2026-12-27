# Moving residents and changing fees

Code: `supabase/migrations/20261227000040_resident_moves.sql` and `..41_late_moves.sql`, `src/features/residents/move-*`.
Checks: `npm run verify:moves` (rules), `npm run verify:moves-ui` (browser).

## Rules
- One person keeps one record. `residents.building_id` changes only through `move_resident`.
- Old stays, dues, payments and receipts keep the building they happened in. A payment counts for the building that received it.
- Paid money is never edited. Documents, login and open requests move with the person; complaints stay with the old building.
- The deposit stays with the person. If the new room needs a bigger deposit, record the extra amount as usual.

## Cases
| Case | What happens |
|---|---|
| Dearer room, from the next period | This period stays as billed, the next one has the new amount |
| Dearer room, from the move date | One extra charge: difference x remaining days / days in the period |
| Cheaper room, period not paid | This period is reduced for the remaining days |
| Cheaper room, period already paid | The next dues are reduced; more periods are used if one is not enough |
| Paid several months ahead | The same calculation for every paid period |
| Two changes in one period | Each is counted from its own day |
| Another plan with another rhythm (monthly to weekly) | The old fee ends, unused days are given back, the new fee starts its own periods |
| Fee stopped (for example no food in the new building) | It ends. Money that cannot be taken off another fee is shown, to be given back by hand |
| New rent from a later month | The months before it are billed at the old rent |
| Other building, same rent | The fee continues there with the same dates |
| Planned move | The bed is held; the daily job moves them and changes the fee. If the bed is not free, managers are told why and it is tried again the next day |
| Moves that wait for each other | The daily job repeats until nothing more can move |
| Wrong bed chosen today | Moving again on the check-in day replaces the stay |
| Resident without a bed | Can change building without choosing one |
| Resident who gave notice | Cannot move on or after the leaving date |
| Manager of only one building | Cannot move someone in or out of a building they may not open |
| Electricity bill of the old building, split later | The person still gets their share, booked in the old building |
