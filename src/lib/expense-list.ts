import type { BankSubmissionStatus, Expense, ExpenseStatus, Workspace } from "./schema";
import { expenseIsOverdue, migrateExpenseStatus } from "./expenses";

export type ExpenseFilters = {
  query: string;
  status: string;
  bankStatus: string;
  source: string;
  categories: string[];
  trade: string;
  contact: string;
  offer: string;
  sort: string;
};

export function bankStatus(expense: Expense): BankSubmissionStatus {
  return expense.bank_status ?? migrateExpenseStatus(expense.status).bank_status;
}

export function filterExpenses(
  expenses: Expense[],
  workspace: Pick<Workspace, "contacts" | "offers" | "trades">,
  filters: ExpenseFilters,
  today: string,
) {
  const search = filters.query.trim().toLowerCase();
  return expenses
    .filter(
      (expense) =>
        filters.status === "all" ||
        (filters.status === "overdue"
          ? expenseIsOverdue(expense, today)
          : expense.status === filters.status),
    )
    .filter((expense) => {
      const currentStatus = bankStatus(expense);
      return (
        filters.bankStatus === "all" ||
        (filters.bankStatus === "not_submitted"
          ? currentStatus === "einzureichen" || currentStatus === "nicht_festgelegt"
          : filters.bankStatus === "completed"
            ? currentStatus === "ausgezahlt" || currentStatus === "abgelehnt"
            : currentStatus === filters.bankStatus)
      );
    })
    .filter(
      (expense) =>
        filters.source === "all" ||
        (filters.source === "none"
          ? !expense.budget_pot_id
          : expense.budget_pot_id === filters.source),
    )
    .filter(
      (expense) =>
        !filters.categories.length || filters.categories.includes(expense.category ?? "none"),
    )
    .filter(
      (expense) =>
        (filters.trade === "all" || expense.trade_id === filters.trade) &&
        (filters.contact === "all" || expense.contact_id === filters.contact) &&
        (filters.offer === "all" || expense.offer_id === filters.offer),
    )
    .filter((expense) => {
      if (!search) return true;
      const contact = workspace.contacts.find((item) => item.id === expense.contact_id);
      const offer = workspace.offers.find((item) => item.id === expense.offer_id);
      const trade = workspace.trades.find((item) => item.id === expense.trade_id)?.name ?? "–";
      return [
        expense.title,
        expense.vendor,
        expense.category,
        contact?.name,
        contact?.company,
        offer?.title,
        offer?.contractor,
        trade,
      ]
        .join(" ")
        .toLowerCase()
        .includes(search);
    })
    .sort((left, right) => {
      if (filters.sort === "due")
        return (left.due_date || "9999").localeCompare(right.due_date || "9999");
      if (filters.sort === "amount") return Number(right.amount) - Number(left.amount);
      if (filters.sort === "title") return left.title.localeCompare(right.title);
      return (right.expense_date ?? "").localeCompare(left.expense_date ?? "");
    });
}

export type ExpenseTotals = {
  total: number;
  overdueTotal: number;
  hasRejected: boolean;
  byStatus: Record<ExpenseStatus, number>;
  byBankStatus: Record<BankSubmissionStatus, number>;
  bySource: Map<string | null, number>;
};

export function expenseTotals(expenses: Expense[], today: string): ExpenseTotals {
  const byStatus: Record<ExpenseStatus, number> = {
    offen: 0,
    bezahlt: 0,
    eingereicht: 0,
    erstattet: 0,
    abgelehnt: 0,
  };
  const byBankStatus: Record<BankSubmissionStatus, number> = {
    nicht_festgelegt: 0,
    einzureichen: 0,
    eingereicht: 0,
    ausgezahlt: 0,
    abgelehnt: 0,
  };
  const bySource = new Map<string | null, number>();
  let total = 0;
  let overdueTotal = 0;
  let hasRejected = false;

  for (const expense of expenses) {
    const amount = Number(expense.amount);
    const currentBankStatus = bankStatus(expense);
    total += amount;
    byStatus[expense.status] += amount;
    byBankStatus[currentBankStatus] += amount;
    bySource.set(
      expense.budget_pot_id ?? null,
      (bySource.get(expense.budget_pot_id ?? null) ?? 0) + amount,
    );
    if (expenseIsOverdue(expense, today)) overdueTotal += amount;
    if (currentBankStatus === "abgelehnt") hasRejected = true;
  }

  return { total, overdueTotal, hasRejected, byStatus, byBankStatus, bySource };
}
