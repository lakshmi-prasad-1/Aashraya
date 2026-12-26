# Design rules

Short rules so every page looks and reads the same. The components live in `src/components/`; tones live in `src/lib/status.ts`.

## Status
- One component: `Badge` (kit.tsx). A 6px dot plus medium-weight text. No background, no ring, no pill.
- Green (`good`) means done or paid only. `brand` renders dark neutral. Normal priority is `neutral` everywhere.
- Amber (`warn`) needs attention soon. Red (`bad`) is overdue, urgent or failed.
- Take the tone from `src/lib/status.ts` (`COMPLAINT_STATUS_TONE`, `PRIORITY_TONE`, `DUE_STATUS_TONE`, `BED_STATE_TONE`, ...). Do not define local tone maps.
- `Chip` is a filled pill. Only for counts such as new notifications.

## Type scale
- Nothing below 12px (`text-xs`). No `text-[10px]`, `text-[0.7rem]` or `tracking-[...]`.
- Body and table text `text-sm`. Page title `text-3xl sm:text-4xl`. Section title `text-xl`.
- Uppercase letter-spaced text only for sidebar group labels. Table headers and stat labels are sentence case, `font-medium text-zinc-600`.

## Radii
- `rounded-lg` for controls (buttons, inputs, selects, small tiles).
- `rounded-xl` for cards, tables, dialogs. No `rounded-2xl` or arbitrary radii. `rounded-full` only for dots, spinners and `Chip`.

## Elevation
- Cards use `border` plus `shadow-card`, nothing else. No hover lift, no `shadow-pop`, `shadow-inner`, `shadow-2xl`.
- No `backdrop-blur`, no blurred blobs, no gradients. The page background is a flat colour.

## Buttons
- Primary: `SubmitButton`, `ButtonLink`. Secondary: `ButtonLink variant="secondary"`, `SmallButton`. Danger: `SmallButton danger`.
- Minimum height 40px (`min-h-10`), `text-sm`. The primary colour is `bg-blue-700` (the brand green). Never `bg-blue-600`.
- While saving a button keeps its size, shows a spinner and "Saving...". Deleting or reversing asks first (`confirm`, or `dialog` for the in-page `ConfirmDialog`).
- Show errors above the buttons (`ActionForm` does this). Field errors go through `Field error="..."`.

## Vocabulary
- resident (not tenant or guest). Rent: due, overdue, not yet due, paid in advance. Security deposit. Joined / left.
- complaint. Room change request. Staff = employees, team = logins.
- Buttons: Add = create, Save = edit, Record = money only, Show = filters.
- Money labels: `Amount (₹)` (use `RUPEE` from format.ts). Months: `Dec 2026` (use `formatMonth`).
- Plain direct copy. No taglines, no exclamation marks, no emoji, no em dashes.

## Forms
- Optional fields say so: `<Field optional />`. Phone numbers: `<PhoneField />` or `variant="phone"` (10 digits, starts 6 to 9).
- Empty states: a small grey icon, a title, one line, and an optional action `{ label, href }`.

## Database
- New RLS policies must use `org in (select public._perm_orgs('perm'))` and `bid in (select public._building_ids())`.
- Never call `has_permission()` or `can_access_building()` on row columns: they run once per row.
