# Direct payments

Residents pay the PG directly (UPI app or bank), then send the UTR. The owner or manager finds that UTR in the bank or UPI app and approves it. Aashraya never touches the money.

## The rules
1. **Only an approved payment is money.** What residents send is kept in `payment_submissions`. No balance, report or dashboard reads that table. Approving calls `record_payment`, the same function staff use, so there is one way money enters the books.
2. **Oldest fee first.** Extra money is kept as advance and pays the next fee by itself. Paying more than what is left needs a tick from the resident.
3. **One UTR, one payment.** Per organization, a UTR can be on one live payment and one waiting submission. This covers payments typed in by hand too (cash and cheque are left out).
4. **Nothing can be edited.** A sent payment can be taken back while it waits. A decided one never changes; an approved one is undone by reversing its receipt.
5. **What a building's residents see** = the building's own methods + the ones for all buildings, unless that building is set to show only its own. There is no other rule.
6. **What the resident must send** is set per payment method: the screenshot (mandatory, optional or not asked) and up to 20 of the property's own questions, each mandatory or optional. Answer types: text, long text, number, date, yes / no, choose from a list. Amount, date and UTR are always asked. The database checks the answers, and keeps each one with the question as it was asked, so changing the questions later does not change old answers.

## Who may do what
| | Owner | Manager (own buildings) | Staff | Resident |
|---|---|---|---|---|
| Methods for all buildings | yes | sees them | no | sees active ones |
| A building's own methods | yes | yes (`payment_methods.manage`) | no | sees active ones |
| Approve or reject | yes | yes (`payments.record`) | no | no |
| Reverse a receipt | yes | no (`payments.reverse`) | no | no |

Owners get a notification when somebody else changes a payment method. Everything is in Activity.

## Cases handled
| Case | What happens |
|---|---|
| Two people approve at once, or a double click | One payment. The second is told it was already approved |
| Approve and reject (or take back) at once | The first one counts, the other is refused |
| Staff typed the payment in while it was waiting | Approving links it to that receipt and adds nothing |
| Same UTR for another resident or amount | Refused, with the receipt number |
| One transfer for two residents (brothers, for example) | One sends the UTR. Record the other's share by hand with a reference like "123456789012 share 2" |
| Rejected by mistake or typed wrong | The resident sends it again with the same UTR. The card says it was rejected before |
| Method switched off or removed after they paid to it | Still accepted; the card says it is turned off |
| Questions changed while a resident has the Pay page open | They are told what is missing and the new question appears; what they typed stays |
| Method switched off after they paid | Missing answers or screenshot do not stop them |
| Resident moves building while one is waiting | It goes along; the new building's manager decides |
| Check-out or delete with one waiting | Refused until it is decided |
| Approved, then the receipt is reversed | The fee is pending again, the resident sees "Reversed" and why |
| Too many | At most 5 waiting and 15 a day per resident |

Checks: `npm run verify:payments` (rules, permissions, people acting at the same moment) and `npm run verify:payments-ui` (the screens, on a phone).
