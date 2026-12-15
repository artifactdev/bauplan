import type { AccountTransfer, CreditRepayment, CreditTerms, Expense, Invoice } from "./schema";
import { todayISO } from "./format";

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

function daySerial30(value: string) {
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Math.min(Number(value.slice(8, 10)), 30);
  return year * 360 + (month - 1) * 30 + day;
}

/** 30/360 interest days of one calendar day; each month totals 30 days. */
function dayWeight30(value: string) {
  return daySerial30(shiftISODate(value, 1)) - daySerial30(value);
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
 * Day before the month of the first installment starts: by then the rest is assumed to be drawn,
 * so the repayment phase starts from the full loan.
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
    // 30/360: each month has 30 interest days, so full months cost one twelfth of the annual
    // interest while a drawdown accrues pro rata from its booking date within the month.
    const weight = dayBasis === 30 ? dayWeight30(date) : 0;
    const dayInterest =
      dayBasis === 30
        ? (balance * annualRate * weight) / 100 / 360
        : (balance * annualRate) / 100 / dayBasis;
    const dayCommitment =
      date >= commitmentStart
        ? dayBasis === 30
          ? (Math.max(0, principal - drawn) * commitmentRate * weight) / 100 / 30
          : (Math.max(0, principal - drawn) * commitmentRate) / 100 / dayCountMonth(date)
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
      const interestPart = interestSinceInstallment;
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
    const weight = dayBasis === 30 ? dayWeight30(date) : 0;
    const dayInterest =
      dayBasis === 30
        ? (balance * annualRate * weight) / 100 / 360
        : (balance * annualRate) / 100 / dayBasis;
    const dayCommitment =
      date > commitmentFreeEnd
        ? dayBasis === 30
          ? (Math.max(0, principal - balance) * commitmentRate * weight) / 100 / 30
          : (Math.max(0, principal - balance) * commitmentRate) / 100 / dayCountMonth(date)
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
