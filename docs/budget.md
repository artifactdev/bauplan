# Budget logic

Implemented in `src/lib/calc.ts`, covered by `src/lib/calc.test.ts`.

## Terms

| Term          | Meaning                                                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Planned**   | Planned amount for the cost item                                                                                                      |
| **Committed** | Sum of **accepted** quotes                                                                                                            |
| **Invoiced**  | Sum of expenses, including invoice expenses                                                                                           |
| **Expected**  | Best estimate of final costs: accepted quotes unless expenses exceed them; without an accepted quote, the higher of plan and expenses |
| **Paid**      | Expenses with status ≠ open                                                                                                           |
| **Remaining** | Total budget − Expected (from budget)                                                                                                 |

The Budget page and dashboard show budget usage as one bar split into **Paid from budget**, **Still to pay** and **Available** (or **Over budget**), which always adds up to the total budget. **Expected total costs** can be higher than **Expected from budget** when part of a cost (for example private payments for **Anschaffung**) is paid outside the budget; the Budget page lists this difference explicitly.

## Financing

The project's existing `total_budget` field is now presented as **Initial bank budget**. Its stored value is preserved during upgrades; it is not increased or rewritten when additional funds arrive.

Record received money under **Budget → Additional funding**, with a payment source (for example **Oma**), positive amount, received date, and optional note. The source picker can create a new budget-counting payment source inline. Multiple receipts may belong to the same source.

Money can also be moved between payment sources without recording an expense, for example from the bank budget to a joint account. Record it under **Budget → Transfers between accounts** with source, target, amount, date, and an optional note. The target does not have to deduct from the budget, because the money stays in the project; only the source decides whether interest runs. The total budget stays unchanged: the target source card counts the amount as **transferred in** and the source card as **transferred out**. An expense later paid from the target source is deducted there once; it is not charged to the bank source again. The transfer date can be changed retroactively at any time; this immediately recalculates the interest.

**Total budget = initial bank budget + all recorded incoming funds.** A received payment is financing, not a negative expense, and does not increase incurred or paid costs. Actual expenses are recorded only once under Expenses, selecting the matching source. For example, €100,000 initial bank budget + €10,000 received − €3,000 eligible expenses leaves €107,000 when there are no other planned/committed costs.

The Budget page shows the bank/additional-funding breakdown, an editable ledger, and received/spent/remaining totals per funded source. Source balances include all assigned expenses (including open expenses and expenses without cost items); project expected/paid totals retain the cost-item rules below. Negative source balances are shown, not silently capped. Editing or deleting a receipt updates the total budget, but never changes existing expenses. A source with recorded incoming funds cannot be deleted or excluded from budget deductions until its entries are moved or removed.

Additional funds do not change the bank loan principal or create bank drawdowns. Credit calculations still include only expenses paid from the configured bank source and transfers out of it. Existing projects and workspaces without funding entries behave as before.

## Rules

1. **No double counting:** per cost item use accepted quotes unless incurred expenses exceed them; without an accepted quote, use the higher of the planned amount and incurred expenses. A quote and its expenses are never added together. Multiple partial invoices are separate expenses, optionally linked to the same quote.
2. Only **accepted** quotes count. **Requested**, received, and rejected quotes have no effect.
3. Bank expenses always contribute to the project budget, even without a cost-item assignment. Other expenses need an existing cost item to contribute. The default **Anschaffung** and **Rückbau** items also appear in project expense totals when paid from another source, but do not reduce the budget unless paid from **Bank**. Their private payments are subtracted from the expected budget amount, so an accepted quote for the full cost is not charged to the bank budget again. Trades group cost items; they are not separate budget units.
4. Eligible **expenses** count as incurred costs. Payment status **open** means unpaid, and **paid** means paid. The independent bank status does not by itself make a submitted or rejected expense paid.
5. On bank **approved / paid out**, the expense becomes paid and moves to the source named **Bank**; it remains counted as spent and is shown separately. When rejected, payment remains unchanged and an existing non-bank source is retained; otherwise a non-bank source must be selected. A contractor invoice can remain open while submitted; a private purchase can already be paid. Legacy submitted/reimbursed/rejected statuses migrate as paid to preserve previous accounting; check old submitted invoices and correct any that are still open.

## Payment sources

Expenses have a "Paid from" field (e.g. **Bank**, **Private**). Sources are managed in **Settings → Payment sources**, each with a switch "Deduct from total budget". The **Bank** source always deducts from the budget, regardless of that switch. Other sources follow the switch for regular cost items; expenses under **Anschaffung** or **Rückbau** remain visible in dashboard expense totals but do not reduce the budget when paid from a non-bank source.

## Credit interest calculator

Loan terms, repayments, and the full monthly calculation are managed on the **Credit** page. Enter the contract's loan/net loan amount once, fixed nominal rate, monthly installment, installment count, and the single date by which the loan must be fully drawn. That date is also the start date for commitment interest and the first scheduled full installment. Effective annual rate, fixed-rate end, payout rate, and repayment rate are captured for reference; the nominal rate is used for interest calculations. The dashboard shows the current month's forecast and actual interest-to-date, plus the next month's forecast, once loan terms are configured. The calculator uses the selected payment source as the credit source. Non-open expenses are actual bank-funded drawdowns; open expenses are included in the forecast. Transfers out of the credit source count as drawdowns on their transfer date even though no expense is linked yet: past and current dates are actual, future dates belong to the forecast; expenses paid from the target source do not create a second drawdown. The planned/actual payment date is preferred. Open expenses fall back to their due date, then expense date; paid expenses fall back directly to their expense date. Migrated invoices retain their original dates and therefore the same drawdown timing.

Interest is accrued daily on the outstanding drawn balance. The interest method is selectable: **30/360** (every month costs exactly one twelfth of the annual rate, e.g. €201,000 × 4.1 % ÷ 12 = €686.75, as most German banks bill), act/360 or act/365. Until the first installment only the interest on the drawn amount is paid, month by month. From the full-drawdown date the contract installment is projected monthly; only the interest since the month before the first installment (afterwards since the previous installment) is offset against it and the remainder reduces principal. Commitment interest is prorated by the number of calendar days in each month on the amount that was never drawn, from the contract's commitment-interest date (inclusive); repaid principal of an annuity loan cannot be drawn again and does not increase it. The outstanding balance is capped at the configured total credit and cannot fall below zero.

On the **Credit** page only five values are required, as shown in the bank app: loan amount, fixed nominal rate, initial repayment rate, "repayment-free until / first installment on" and the monthly commitment-interest rate. The installment (`amount × (rate + repayment rate) ÷ 12`, e.g. €361,000 × 5.85 % ÷ 12 = €1,759.88) and the number of installments are calculated; both can be overridden under "More details", together with effective rate, fixed-rate end, payout rate, interest method and the assumed full-drawdown date. A check box shows the monthly interest on the drawn amount, the installment, the number of installments and the commitment fees, to compare with the bank. The monthly overview is a single timeline (past months actual, current and future months forecast) with interest/installment, repayment part, commitment fees, total per month and remaining debt; it shows about a year ahead (up to just after the repayment start) and can be expanded to all months.

The forecast only knows drawdowns that are recorded as bank expenses or as transfers out of the bank source. Commitment interest runs until the rest is drawn, and the rest is usually drawn step by step against submitted invoices. Unless you set an **assumed date of full drawdown** under "More details", the forecast therefore assumes that the remaining undrawn amount is drawn by the start of repayment (the day before the month of the first installment): from then on interest is charged on the full loan, no commitment interest arises, and the installment is the whole monthly burden (interest + repayment). Interest follows the 30/360 convention on the balance at the start of the month, so the part-month of the first drawdown costs nothing and the first full month costs one twelfth of the annual interest. The Credit page shows the monthly burden: this month (interest on the drawn amount) and, after the first installment, the installment plus commitment interest, and the monthly table has the repayment part.

Actual costs use only payments marked paid; the forecast also includes unpaid entries with a planned date. Manually recorded repayments reduce the balance in both scenarios; the contract installment is projected only in the forecast. These are estimates; confirm day-count, fee and payment-date rules against the loan agreement.

## Tests

Coverage includes: planned amount without orders, no double counting of quote + invoice, rejected and requested quotes ignored, expense statuses, daily credit interest, repayment effects, source-aware actual/forecast payments, transfers between sources without double drawdowns, and zero-interest annuity calculations.
