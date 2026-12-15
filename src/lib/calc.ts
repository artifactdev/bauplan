import type {
  AccountTransfer,
  BudgetPot,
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

export {
  annuityPayment,
  bankFundedPayments,
  calculateCreditCosts,
  creditMonthlyBurden,
  creditTimeline,
  defaultFullDrawDate,
  installmentCount,
  suggestedInstallment,
} from "./credit-calc";
export type { CreditMonth, CreditPayment, CreditSummary, CreditTimelineRow } from "./credit-calc";
