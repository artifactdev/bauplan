import type {
  AccountTransfer,
  BudgetPot,
  CreditRepayment,
  CreditTerms,
  Expense,
  FundingEntry,
  Invoice,
  Workspace,
} from "./schema";
import { DEFAULT_COST_ITEM_TITLES } from "./schema";
import { todayISO } from "./format";

export type ItemSummary = {
  id: string;
  title: string;
  trade_id: string | null;
  planned: number; // entered plan, falling back to accepted offers where no plan exists
  committed: number; // accepted offers
  invoiced: number; // all invoices
  paid: number; // paid invoices
  expected: number; // best estimate of final cost, no double counting
  budgetExpected: number; // expected amount deducted from the total budget
  budgetPaid: number; // part of budgetExpected that is already paid
};

/**
 * Expected cost per item = the most concrete figure known:
 * invoices if they exceed the accepted offer, otherwise the accepted offer,
 * otherwise the planned amount. Offers and invoices for the same item are
 * never added together.
 */
export function expectedCost(planned: number, committed: number, invoiced: number) {
  if (committed > 0) return Math.max(committed, invoiced);
  return Math.max(planned, invoiced);
}

/** Expenses (receipts, general bills) always count as spent money. Only status "offen" is unpaid. */
const expPaid = (e: Expense) => e.status !== "offen";

export type PotSummary = BudgetPot & {
  spent: number;
  paid: number;
  received: number;
  transferredIn: number;
  transferredOut: number;
  remaining: number;
};

/** Totals per payment source (expenses + invoices + money moved between sources). */
export function summarizePots(
  pots: BudgetPot[],
  expenses: Expense[],
  invoices: Invoice[],
  funding: FundingEntry[] = [],
  transfers: AccountTransfer[] = [],
): PotSummary[] {
  return pots.map((p) => {
    const ex = expenses.filter((e) => e.budget_pot_id === p.id);
    const inv = invoices.filter((i) => i.budget_pot_id === p.id);
    const spent =
      ex.reduce((s, e) => s + Number(e.amount), 0) + inv.reduce((s, i) => s + Number(i.amount), 0);
    const paid =
      ex.filter(expPaid).reduce((s, e) => s + Number(e.amount), 0) +
      inv.filter((i) => i.paid).reduce((s, i) => s + Number(i.amount), 0);
    const received = funding
      .filter((entry) => entry.budget_pot_id === p.id)
      .reduce((sum, entry) => sum + Number(entry.amount), 0);
    const transferredIn = transfers
      .filter((transfer) => transfer.to_pot_id === p.id)
      .reduce((sum, transfer) => sum + Number(transfer.amount), 0);
    const transferredOut = transfers
      .filter((transfer) => transfer.from_pot_id === p.id)
      .reduce((sum, transfer) => sum + Number(transfer.amount), 0);
    return {
      ...p,
      spent,
      paid,
      received,
      transferredIn,
      transferredOut,
      remaining: received + transferredIn - spent - transferredOut,
    };
  });
}

/** Bank always counts; other sources count when unassigned or marked for budget deduction. */
export function countsTowardBudget(potId: string | null | undefined, pots: BudgetPot[]) {
  if (!potId) return true;
  const p = pots.find((x) => x.id === potId);
  return !p || isBankPot(p) || p.deducts_from_budget;
}

export function isBankPot(pot: BudgetPot | undefined) {
  return pot?.name.trim().toLocaleLowerCase() === "bank";
}

function isSpecialCostItem(title: string) {
  const normalized = title.trim().toLocaleLowerCase();
  return DEFAULT_COST_ITEM_TITLES.some(
    (defaultTitle) => defaultTitle.toLocaleLowerCase() === normalized,
  );
}

export function summarize(
  wsIn: Pick<Workspace, "cost_items" | "offers" | "invoices" | "projects"> & {
    expenses?: Expense[];
    budget_pots?: BudgetPot[];
    funding_entries?: FundingEntry[];
    account_transfers?: AccountTransfer[];
  },
) {
  // Bank transactions always count; other sources need a cost item and follow
  // the source setting, except acquisition/demolition expenses shown separately.
  const potList = wsIn.budget_pots ?? [];
  const costItemIds = new Set(wsIn.cost_items.map((item) => item.id));
  const allExpenses = wsIn.expenses ?? [];
  const costItemsById = new Map(wsIn.cost_items.map((item) => [item.id, item]));
  const invoices = wsIn.invoices.filter((invoice) => {
    const costItem = invoice.cost_item_id ? costItemsById.get(invoice.cost_item_id) : undefined;
    const bank = isBankPot(potList.find((pot) => pot.id === invoice.budget_pot_id));
    return (
      bank ||
      (!!costItem &&
        (countsTowardBudget(invoice.budget_pot_id, potList) || isSpecialCostItem(costItem.title)))
    );
  });
  const expenses = allExpenses.filter((expense) => {
    const costItem = expense.cost_item_id ? costItemsById.get(expense.cost_item_id) : undefined;
    const bank = isBankPot(potList.find((pot) => pot.id === expense.budget_pot_id));
    return (
      bank ||
      (!!costItem &&
        (countsTowardBudget(expense.budget_pot_id, potList) || isSpecialCostItem(costItem.title)))
    );
  });
  const funding = wsIn.funding_entries ?? [];
  const pots = summarizePots(
    potList,
    allExpenses,
    wsIn.invoices,
    funding,
    wsIn.account_transfers ?? [],
  );
  const items: ItemSummary[] = wsIn.cost_items.map((c) => {
    const committed = wsIn.offers
      .filter((o) => o.cost_item_id === c.id && o.status === "accepted")
      .reduce((s, o) => s + Number(o.amount), 0);
    const inv = invoices.filter((i) => i.cost_item_id === c.id);
    const ex = expenses.filter((e) => e.cost_item_id === c.id);
    const budgetInv = inv.filter((i) => {
      const bank = isBankPot(potList.find((pot) => pot.id === i.budget_pot_id));
      return bank || (!isSpecialCostItem(c.title) && countsTowardBudget(i.budget_pot_id, potList));
    });
    const budgetEx = ex.filter((e) => {
      const bank = isBankPot(potList.find((pot) => pot.id === e.budget_pot_id));
      return bank || (!isSpecialCostItem(c.title) && countsTowardBudget(e.budget_pot_id, potList));
    });
    const amount = (rows: { amount: number }[]) =>
      rows.reduce((sum, row) => sum + Number(row.amount), 0);
    const invoiced = amount(inv) + amount(ex);
    const paid = amount(inv.filter((i) => i.paid)) + amount(ex.filter(expPaid));
    const enteredPlan = Number(c.planned);
    const planned = enteredPlan > 0 ? enteredPlan : committed;
    const budgetInvoiced = amount(budgetInv) + amount(budgetEx);
    const expected = expectedCost(planned, committed, invoiced);
    const budgetPaidAmount =
      amount(budgetInv.filter((i) => i.paid)) + amount(budgetEx.filter(expPaid));
    const nonBankInvoiced =
      amount(inv.filter((i) => !isBankPot(potList.find((pot) => pot.id === i.budget_pot_id)))) +
      amount(ex.filter((e) => !isBankPot(potList.find((pot) => pot.id === e.budget_pot_id))));
    const budgetExpected = isSpecialCostItem(c.title)
      ? Math.max(0, expected - nonBankInvoiced)
      : expectedCost(planned, committed, budgetInvoiced);
    return {
      id: c.id,
      title: c.title,
      trade_id: c.trade_id,
      planned,
      committed,
      invoiced,
      paid,
      expected,
      budgetExpected,
      budgetPaid: Math.min(budgetPaidAmount, budgetExpected),
    };
  });
  const sum = (k: keyof ItemSummary) => items.reduce((s, i) => s + (i[k] as number), 0);
  const unassignedInvoices = invoices.filter(
    (invoice) => !invoice.cost_item_id || !costItemIds.has(invoice.cost_item_id),
  );
  const unassignedExpenses = expenses.filter(
    (expense) => !expense.cost_item_id || !costItemIds.has(expense.cost_item_id),
  );
  const unassignedAmount = (rows: { amount: number }[]) =>
    rows.reduce((total, row) => total + Number(row.amount), 0);
  const unassignedInvoiced =
    unassignedAmount(unassignedInvoices) + unassignedAmount(unassignedExpenses);
  const unassignedPaid =
    unassignedAmount(unassignedInvoices.filter((invoice) => invoice.paid)) +
    unassignedAmount(unassignedExpenses.filter(expPaid));

  const bankBudget = Number(wsIn.projects[0]?.total_budget ?? 0);
  const additionalFunding = funding.reduce((sum, entry) => sum + Number(entry.amount), 0);
  const budget = bankBudget + additionalFunding;
  const planned = sum("planned");
  const committed = sum("committed");
  const invoiced = sum("invoiced") + unassignedInvoiced;
  const paid = sum("paid") + unassignedPaid;
  const expected = sum("expected") + unassignedInvoiced;
  const budgetExpected =
    sum("budgetExpected") +
    unassignedAmount(
      unassignedInvoices.filter((invoice) => countsTowardBudget(invoice.budget_pot_id, potList)),
    ) +
    unassignedAmount(
      unassignedExpenses.filter((expense) => countsTowardBudget(expense.budget_pot_id, potList)),
    );
  const budgetPaid =
    sum("budgetPaid") +
    unassignedAmount(
      unassignedInvoices.filter(
        (invoice) => invoice.paid && countsTowardBudget(invoice.budget_pot_id, potList),
      ),
    ) +
    unassignedAmount(
      unassignedExpenses.filter(
        (expense) => expPaid(expense) && countsTowardBudget(expense.budget_pot_id, potList),
      ),
    );
  const expensesTotal = expenses.reduce((s, e) => s + Number(e.amount), 0);
  const reimbursed = expenses
    .filter((e) => e.bank_status === "ausgezahlt" || (!e.bank_status && e.status === "erstattet"))
    .reduce((s, e) => s + Number(e.amount), 0);

  return {
    items,
    budget,
    bankBudget,
    additionalFunding,
    planned,
    committed,
    invoiced,
    paid,
    open: invoiced - paid,
    expected,
    budgetExpected,
    budgetPaid: Math.min(budgetPaid, budgetExpected),
    remaining: budget - budgetExpected,
    expensesTotal,
    reimbursed,
    pots,
  };
}

export function isOverdue(due: string | null, done: boolean, today = todayISO()) {
  return !!due && !done && due < today;
}

export type CreditPayment = {
  amount: number;
  date: string;
  actual: boolean;
};

export type CreditMonth = {
  month: string;
  actualDraws: number;
  plannedDraws: number;
  actualBalance: number;
  plannedBalance: number;
  actualInterest: number;
  actualCommitment: number;
  plannedInterest: number;
  plannedCommitment: number;
  /** Cash paid to the bank for the loan itself: interest until the first installment, then the installment. */
  plannedPayment: number;
  /** Principal repaid in the month (part of the installment). */
  plannedRepayment: number;
  actualCumulative: number;
  plannedCumulative: number;
};

export type CreditSummary = {
  months: CreditMonth[];
  actualInterest: number;
  actualCommitment: number;
  plannedInterest: number;
  plannedCommitment: number;
  actualBalance: number;
  plannedBalance: number;
  /** Forecast balance when the first installment is due (the principal repayment starts from it). */
  balanceAtRepaymentStart: number;
  annuity: number | null;
};

function validISODate(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function shiftISODate(value: string, days: number) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function monthStart(value: string) {
  return `${value.slice(0, 7)}-01`;
}

function nextMonth(value: string) {
  const date = new Date(`${monthStart(value)}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString().slice(0, 10);
}

function dayCountMonth(value: string) {
  return (
    (Date.parse(`${nextMonth(value)}T00:00:00Z`) - Date.parse(`${monthStart(value)}T00:00:00Z`)) /
    86_400_000
  );
}

/** Monthly installment from loan amount, nominal rate and initial repayment rate (both % p. a.). */
export function suggestedInstallment(total: number, annualRate: number, repaymentRate: number) {
  if (
    !(total > 0) ||
    !(annualRate >= 0) ||
    !(repaymentRate >= 0) ||
    annualRate + repaymentRate <= 0
  )
    return null;
  return Math.round(((total * (annualRate + repaymentRate)) / 1200) * 100) / 100;
}

/** Number of installments until the loan is repaid, or null if the installment never covers the interest. */
export function installmentCount(total: number, annualRate: number, installment: number) {
  if (!(total > 0) || !(installment > 0) || !(annualRate >= 0)) return null;
  const monthly = annualRate / 1200;
  if (monthly === 0) return Math.ceil(total / installment - 1e-9);
  if (installment <= total * monthly) return null;
  return Math.ceil(-Math.log(1 - (total * monthly) / installment) / Math.log(1 + monthly) - 1e-9);
}

export function annuityPayment(balance: number, annualRate: number, months: number): number | null {
  if (
    balance <= 0 ||
    !Number.isFinite(balance) ||
    !Number.isFinite(annualRate) ||
    !Number.isInteger(months) ||
    months <= 0
  )
    return null;
  const monthlyRate = annualRate / 100 / 12;
  if (monthlyRate === 0) return balance / months;
  const growth = (1 + monthlyRate) ** months;
  return (balance * monthlyRate * growth) / (growth - 1);
}

/**
 * Calculates actual costs from paid bank-funded records and a forecast from
 * those records plus unpaid planned bank-funded records. Dates are treated as
 * inclusive for interest accrual; the loan repayment date ends the calculation.
 */
export function calculateCreditCosts(
  terms: CreditTerms,
  payments: CreditPayment[],
  repayments: CreditRepayment[],
  today = todayISO(),
): CreditSummary | null {
  const {
    total_credit: principal,
    annual_rate: annualRate,
    commitment_rate: commitmentRate,
    day_basis: dayBasis,
    interest_free_start: start,
    interest_free_end: graceEnd,
    repayment_start: repaymentStart,
    commitment_free_end: commitmentFreeEnd,
  } = terms;
  if (
    !Number.isFinite(principal) ||
    principal <= 0 ||
    !Number.isFinite(annualRate) ||
    annualRate < 0 ||
    !Number.isFinite(commitmentRate) ||
    commitmentRate < 0 ||
    ![30, 360, 365].includes(dayBasis)
  ) {
    return null;
  }

  if (validISODate(terms.first_installment_date)) {
    if (!validISODate(terms.commitment_start ?? terms.commitment_free_end)) return null;
    return calculateContractCreditCosts(terms, payments, repayments, today);
  }

  if (
    !validISODate(start) ||
    !validISODate(graceEnd) ||
    !validISODate(repaymentStart) ||
    !validISODate(commitmentFreeEnd) ||
    repaymentStart < start
  )
    return null;

  const plannedEnd = [repaymentStart, shiftISODate(graceEnd, 1)].sort()[0]!;
  const actualEnd =
    repaymentStart < shiftISODate(today, 1) ? repaymentStart : shiftISODate(today, 1);
  const actualPayments = payments.filter((p) => p.actual && validISODate(p.date) && p.amount > 0);
  const plannedPayments = payments.filter((p) => validISODate(p.date) && p.amount > 0);
  const validRepayments = repayments.filter((r) => validISODate(r.repayment_date) && r.amount > 0);
  const actual = calculateCreditScenario(
    start,
    actualEnd,
    principal,
    annualRate,
    commitmentRate,
    dayBasis,
    commitmentFreeEnd,
    actualPayments,
    validRepayments,
  );
  const planned = calculateCreditScenario(
    start,
    plannedEnd,
    principal,
    annualRate,
    commitmentRate,
    dayBasis,
    commitmentFreeEnd,
    plannedPayments,
    validRepayments,
  );
  const monthKeys = [...new Set([...actual.months.keys(), ...planned.months.keys()])].sort();
  let actualCumulative = 0;
  let plannedCumulative = 0;
  const months = monthKeys.map((month) => {
    const a = actual.months.get(month);
    const p = planned.months.get(month);
    actualCumulative += (a?.interest ?? 0) + (a?.commitment ?? 0);
    plannedCumulative += (p?.interest ?? 0) + (p?.commitment ?? 0);
    return {
      month: month.slice(0, 7),
      actualDraws: a?.draws ?? 0,
      plannedDraws: p?.draws ?? 0,
      actualBalance: a?.balance ?? actual.balance,
      plannedBalance: p?.balance ?? planned.balance,
      actualInterest: a?.interest ?? 0,
      actualCommitment: a?.commitment ?? 0,
      plannedInterest: p?.interest ?? 0,
      plannedCommitment: p?.commitment ?? 0,
      plannedPayment: p?.interest ?? 0,
      plannedRepayment: 0,
      actualCumulative,
      plannedCumulative,
    };
  });
  const actualBalance = actual.balance;
  const plannedBalance = planned.balance;
  return {
    months,
    actualInterest: actual.interest,
    actualCommitment: actual.commitment,
    plannedInterest: planned.interest,
    plannedCommitment: planned.commitment,
    actualBalance,
    plannedBalance,
    balanceAtRepaymentStart: plannedBalance,
    annuity: terms.repayment_months
      ? annuityPayment(plannedBalance, annualRate, terms.repayment_months)
      : null,
  };
}

export type CreditTimelineRow = {
  month: string;
  kind: "actual" | "forecast";
  /** Interest, or the installment once repayment has started. */
  payment: number;
  /** Principal part of the installment (forecast only). */
  repayment: number | null;
  commitment: number;
  total: number;
  balance: number;
  draws: number;
  repaymentStart: boolean;
};

/**
 * One row per month for the loan page: months before the current one show what actually accrued,
 * the current and later months the forecast.
 */
export function creditTimeline(
  summary: CreditSummary,
  today: string,
  firstInstallment: string | null | undefined,
): CreditTimelineRow[] {
  const current = today.slice(0, 7);
  const first = firstInstallment ? firstInstallment.slice(0, 7) : null;
  return summary.months.map((row) => {
    const actual = row.month < current;
    const payment = actual ? row.actualInterest : row.plannedPayment;
    const commitment = actual ? row.actualCommitment : row.plannedCommitment;
    return {
      month: row.month,
      kind: actual ? "actual" : "forecast",
      payment,
      repayment: actual ? null : row.plannedRepayment,
      commitment,
      total: payment + commitment,
      balance: actual ? row.actualBalance : row.plannedBalance,
      draws: actual ? row.actualDraws : row.plannedDraws,
      repaymentStart: row.month === first,
    };
  });
}

const monthKey = (iso: string, shift = 0) => {
  const date = new Date(`${iso.slice(0, 7)}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + shift);
  return date.toISOString().slice(0, 7);
};

/**
 * Monthly cash burden of the loan: this month, and the first full month after the first
 * installment (installment + commitment fees on the undrawn rest).
 */
export function creditMonthlyBurden(
  summary: CreditSummary,
  firstInstallment: string | null | undefined,
  today: string,
) {
  const burden = (key: string) => {
    const month = summary.months.find((row) => row.month === key);
    return month ? { payment: month.plannedPayment, commitment: month.plannedCommitment } : null;
  };
  return {
    now: burden(monthKey(today)),
    afterFirstInstallment: firstInstallment ? burden(monthKey(firstInstallment, 1)) : null,
  };
}

function addMonths(value: string, months: number) {
  const [year = 0, month = 1, day = 1] = value.split("-").map(Number);
  const firstOfMonth = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(
    Date.UTC(firstOfMonth.getUTCFullYear(), firstOfMonth.getUTCMonth() + 1, 0),
  ).getUTCDate();
  firstOfMonth.setUTCDate(Math.min(day, lastDay));
  return firstOfMonth.toISOString().slice(0, 10);
}

function calculateContractCreditCosts(
  terms: CreditTerms,
  payments: CreditPayment[],
  repayments: CreditRepayment[],
  today: string,
): CreditSummary {
  const firstInstallment = terms.first_installment_date!;
  const commitmentStart = validISODate(terms.commitment_start)
    ? terms.commitment_start
    : validISODate(terms.commitment_free_end)
      ? shiftISODate(terms.commitment_free_end, 1)
      : firstInstallment;
  const paymentDates = payments
    .filter((payment) => validISODate(payment.date))
    .map((payment) => payment.date);
  const start = [...paymentDates, commitmentStart, monthStart(today)].sort()[0]!;
  const count =
    Number.isInteger(terms.repayment_count) && Number(terms.repayment_count) > 0
      ? Number(terms.repayment_count)
      : Number.isInteger(terms.repayment_months) && Number(terms.repayment_months) > 0
        ? Number(terms.repayment_months)
        : 360;
  const plannedEnd = shiftISODate(addMonths(firstInstallment, count - 1), 1);
  const actualEnd = [plannedEnd, shiftISODate(today, 1)].sort()[0]!;
  const principal = Number(terms.total_credit);
  const annualRate = Number(terms.annual_rate);
  const commitmentRate = Number(terms.commitment_rate);
  const dayBasis = Number(terms.day_basis);
  const actual = calculateContractScenario(
    start,
    actualEnd,
    principal,
    annualRate,
    commitmentRate,
    dayBasis,
    commitmentStart,
    payments.filter((payment) => payment.actual),
    repayments,
    firstInstallment,
    Number(terms.monthly_installment ?? 0),
    count,
    false,
  );
  const planned = calculateContractScenario(
    start,
    plannedEnd,
    principal,
    annualRate,
    commitmentRate,
    dayBasis,
    commitmentStart,
    withAssumedDraw(payments, terms, principal, today, firstInstallment),
    repayments,
    firstInstallment,
    Number(terms.monthly_installment ?? 0),
    count,
    true,
  );
  const monthKeys = [...new Set([...actual.months.keys(), ...planned.months.keys()])].sort();
  let actualCumulative = 0;
  let plannedCumulative = 0;
  const months = monthKeys.map((month) => {
    const a = actual.months.get(month);
    const p = planned.months.get(month);
    actualCumulative += (a?.interest ?? 0) + (a?.commitment ?? 0);
    plannedCumulative += (p?.interest ?? 0) + (p?.commitment ?? 0);
    return {
      month: month.slice(0, 7),
      actualDraws: a?.draws ?? 0,
      plannedDraws: p?.draws ?? 0,
      actualBalance: a?.balance ?? 0,
      plannedBalance: p?.balance ?? 0,
      actualInterest: a?.interest ?? 0,
      actualCommitment: a?.commitment ?? 0,
      plannedInterest: p?.interest ?? 0,
      plannedCommitment: p?.commitment ?? 0,
      plannedPayment: p?.payment ?? 0,
      plannedRepayment: p?.repayment ?? 0,
      actualCumulative,
      plannedCumulative,
    };
  });
  return {
    months,
    actualInterest: actual.interest,
    actualCommitment: actual.commitment,
    plannedInterest: planned.interest,
    plannedCommitment: planned.commitment,
    actualBalance: actual.balance,
    plannedBalance: planned.balance,
    balanceAtRepaymentStart: planned.balanceAtFirstInstallment,
    annuity:
      Number(terms.monthly_installment) > 0
        ? Number(terms.monthly_installment)
        : terms.repayment_months
          ? annuityPayment(planned.balance, annualRate, terms.repayment_months)
          : null,
  };
}

/**
 * Day before the month of the first installment starts: by then the rest is assumed to be drawn, so
 * that the first installment month already runs on the full loan (30/360 uses month-start balances).
 */
export function defaultFullDrawDate(firstInstallment: string) {
  return shiftISODate(monthStart(firstInstallment), -1);
}

/**
 * Forecast only: the not yet drawn rest is drawn on the assumed date. Without an explicit date it
 * is assumed to be drawn when repayment starts (the contract's full-drawdown deadline). A date in
 * the past is ignored.
 */
function withAssumedDraw(
  payments: CreditPayment[],
  terms: CreditTerms,
  principal: number,
  today: string,
  firstInstallment: string,
) {
  const date = validISODate(terms.assumed_full_draw_date)
    ? terms.assumed_full_draw_date
    : defaultFullDrawDate(firstInstallment);
  if (date <= today) return payments;
  const drawn = payments
    .filter((payment) => validISODate(payment.date) && payment.amount > 0)
    .reduce((sum, payment) => sum + Number(payment.amount), 0);
  const rest = principal - drawn;
  return rest > 0 ? [...payments, { amount: rest, date, actual: false }] : payments;
}

function calculateContractScenario(
  start: string,
  end: string,
  principal: number,
  annualRate: number,
  commitmentRate: number,
  dayBasis: number,
  commitmentStart: string,
  payments: CreditPayment[],
  repayments: CreditRepayment[],
  firstInstallment: string,
  monthlyInstallment: number,
  installmentCount: number,
  applyScheduledInstallments: boolean,
) {
  const movements = new Map<string, { draw: number; repay: number }>();
  const scheduledInstallments = new Set<string>();
  for (let installment = 0; installment < installmentCount; installment += 1) {
    scheduledInstallments.add(addMonths(firstInstallment, installment));
  }
  const addMovement = (date: string, key: "draw" | "repay", amount: number) => {
    if (date < start || date >= end) return;
    const movement = movements.get(date) ?? { draw: 0, repay: 0 };
    movement[key] += amount;
    movements.set(date, movement);
  };
  for (const payment of payments) {
    addMovement(payment.date, "draw", Number(payment.amount));
  }
  for (const repayment of repayments) {
    addMovement(repayment.repayment_date, "repay", Number(repayment.amount));
  }

  const months = new Map<
    string,
    {
      draws: number;
      interest: number;
      commitment: number;
      balance: number;
      payment: number;
      repayment: number;
    }
  >();
  let balanceAtFirstInstallment = 0;
  let balance = 0;
  // Annuity loan: repaid principal cannot be drawn again, so commitment fees apply only to the never-drawn amount.
  let drawn = 0;
  // 30/360: interest and commitment fees use the balance at the start of the month, so a drawdown
  // mid-month (and the part-month it falls in) only costs from the following month.
  let monthBalance = 0;
  let monthDrawn = 0;
  let interest = 0;
  let commitment = 0;
  let interestSinceInstallment = 0;
  // Interest of the drawdown phase is settled separately; only the last month offsets the first installment.
  const interestWindowStart = addMonths(firstInstallment, -1);
  const installmentMonth = monthStart(firstInstallment);
  for (let date = start; date < end; date = shiftISODate(date, 1)) {
    const movement = movements.get(date);
    if (movement) {
      balance = Math.min(principal, Math.max(0, balance + movement.draw - movement.repay));
      drawn = Math.min(principal, drawn + movement.draw);
    }
    if (date === monthStart(date)) {
      monthBalance = balance;
      monthDrawn = drawn;
    }
    // 30/360: every month costs exactly one twelfth of the annual interest, whatever its length.
    const dayInterest =
      dayBasis === 30
        ? (monthBalance * annualRate) / 100 / 12 / dayCountMonth(date)
        : (balance * annualRate) / 100 / dayBasis;
    const dayCommitment =
      date >= commitmentStart
        ? (Math.max(0, principal - (dayBasis === 30 ? monthDrawn : drawn)) * commitmentRate) /
          100 /
          dayCountMonth(date)
        : 0;
    const month = monthStart(date);
    const row = months.get(month) ?? {
      draws: 0,
      interest: 0,
      commitment: 0,
      balance: 0,
      payment: 0,
      repayment: 0,
    };
    row.draws += movement?.draw ?? 0;
    row.interest += dayInterest;
    row.commitment += dayCommitment;
    interest += dayInterest;
    commitment += dayCommitment;
    interestSinceInstallment += dayInterest;
    // Interest is paid month by month until the month of the first installment.
    if (month < installmentMonth) row.payment += dayInterest;
    if (date === interestWindowStart) interestSinceInstallment = 0;
    if (date === firstInstallment) balanceAtFirstInstallment = balance;
    if (applyScheduledInstallments && scheduledInstallments.has(date) && balance > 0) {
      // 30/360 annuity: the interest part is one twelfth of the annual interest on the balance.
      const interestPart =
        dayBasis === 30 ? (monthBalance * annualRate) / 100 / 12 : interestSinceInstallment;
      const principalRepayment = Math.min(balance, Math.max(0, monthlyInstallment - interestPart));
      balance -= principalRepayment;
      row.repayment += principalRepayment;
      row.payment += interestPart + principalRepayment;
      interestSinceInstallment = 0;
    }
    row.balance = balance;
    months.set(month, row);
  }
  return { months, balance, interest, commitment, balanceAtFirstInstallment };
}

function calculateCreditScenario(
  start: string,
  end: string,
  principal: number,
  annualRate: number,
  commitmentRate: number,
  dayBasis: number,
  commitmentFreeEnd: string,
  payments: CreditPayment[],
  repayments: CreditRepayment[],
) {
  const movements = new Map<string, { draw: number; repay: number }>();
  const addMovement = (date: string, kind: "draw" | "repay", amount: number) => {
    if (date < start || date >= end) return;
    const movement = movements.get(date) ?? { draw: 0, repay: 0 };
    movement[kind] += amount;
    movements.set(date, movement);
  };
  for (const payment of payments) {
    addMovement(payment.date, "draw", payment.amount);
  }
  for (const repayment of repayments) {
    addMovement(repayment.repayment_date, "repay", Number(repayment.amount));
  }

  const months = new Map<
    string,
    { draws: number; interest: number; commitment: number; balance: number }
  >();
  let balance = 0;
  let interest = 0;
  let commitment = 0;
  for (let date = start; date < end; date = shiftISODate(date, 1)) {
    const movement = movements.get(date);
    if (movement)
      balance = Math.min(principal, Math.max(0, balance + movement.draw - movement.repay));
    const dayInterest = (balance * annualRate) / 100 / (dayBasis === 30 ? 360 : dayBasis);
    const dayCommitment =
      date > commitmentFreeEnd
        ? (Math.max(0, principal - balance) * commitmentRate) / 100 / dayCountMonth(date)
        : 0;
    const month = monthStart(date);
    const row = months.get(month) ?? { draws: 0, interest: 0, commitment: 0, balance: 0 };
    row.draws += movement?.draw ?? 0;
    row.interest += dayInterest;
    row.commitment += dayCommitment;
    row.balance = balance;
    months.set(month, row);
    interest += dayInterest;
    commitment += dayCommitment;
  }
  return { months, balance, interest, commitment };
}

/**
 * Cash actually leaving the credit source. Transfers to another payment source (e.g. a joint
 * account) count as drawdowns even though no expense is linked yet; expenses paid from the target
 * source must not create a second drawdown.
 */
export function bankFundedPayments(
  invoices: Invoice[],
  expenses: Expense[],
  bankPotId: string | null,
  transfers: AccountTransfer[] = [],
  today = todayISO(),
): CreditPayment[] {
  if (!bankPotId) return [];
  const result: CreditPayment[] = [];
  for (const invoice of invoices) {
    if (invoice.budget_pot_id !== bankPotId) continue;
    const actual = invoice.paid;
    const date = actual
      ? (invoice.payment_date ?? invoice.invoice_date)
      : (invoice.payment_date ?? invoice.due_date ?? invoice.invoice_date);
    if (date) result.push({ amount: Number(invoice.amount), date, actual });
  }
  for (const expense of expenses) {
    if (expense.budget_pot_id !== bankPotId) continue;
    const actual = expense.status !== "offen";
    const date = actual
      ? (expense.payment_date ?? expense.expense_date)
      : (expense.payment_date ?? expense.due_date ?? expense.expense_date);
    if (date) result.push({ amount: Number(expense.amount), date, actual });
  }
  for (const transfer of transfers) {
    if (transfer.from_pot_id !== bankPotId || !transfer.transfer_date) continue;
    result.push({
      amount: Number(transfer.amount),
      date: transfer.transfer_date,
      actual: transfer.transfer_date <= today,
    });
  }
  return result;
}
