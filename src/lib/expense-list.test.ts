import { describe, expect, it } from "vitest";
import type { Expense, Workspace } from "./schema";
import { expenseTotals, filterExpenses } from "./expense-list";

const expense = (id: string, values: Partial<Expense> = {}): Expense => ({
  id,
  title: id,
  vendor: null,
  amount: 10,
  expense_date: "2026-05-01",
  due_date: null,
  payment_date: null,
  category: null,
  trade_id: null,
  cost_item_id: null,
  document_id: null,
  status: "bezahlt",
  bank_status: "ausgezahlt",
  notes: null,
  ...values,
});

const searchData: Pick<Workspace, "contacts" | "offers" | "trades"> = {
  contacts: [
    {
      id: "contact",
      name: "Rita",
      company: "Tile Co",
      trade_id: null,
      phone: null,
      email: null,
      address: null,
      website: null,
      notes: null,
    },
  ],
  offers: [],
  trades: [{ id: "trade", name: "Roofing", budget: 0, color: null }],
};

describe("expense list selectors", () => {
  it("combines status, source, category, links, and linked-record search filters", () => {
    const expenses = [
      expense("match", {
        title: "Tiles",
        amount: 90,
        due_date: "2026-04-30",
        category: "Repair",
        status: "offen",
        bank_status: "nicht_festgelegt",
        trade_id: "trade",
        contact_id: "contact",
        budget_pot_id: "bank",
      }),
      expense("other", { title: "Tiles", amount: 100, status: "offen" }),
    ];

    expect(
      filterExpenses(
        expenses,
        searchData,
        {
          query: "tile co",
          status: "overdue",
          bankStatus: "not_submitted",
          source: "bank",
          categories: ["Repair"],
          trade: "trade",
          contact: "contact",
          offer: "all",
          sort: "amount",
        },
        "2026-05-01",
      ).map(({ id }) => id),
    ).toEqual(["match"]);
  });

  it("preserves date/amount sort directions and calculates status, source, and overdue totals", () => {
    const expenses = [
      expense("older", {
        amount: 15,
        expense_date: "2026-04-01",
        due_date: "2026-04-20",
        status: "offen",
        bank_status: "einzureichen",
        budget_pot_id: "bank",
      }),
      expense("newer", {
        amount: 25,
        expense_date: "2026-04-15",
        bank_status: "abgelehnt",
      }),
    ];

    expect(
      filterExpenses(
        expenses,
        searchData,
        {
          query: "",
          status: "all",
          bankStatus: "all",
          source: "all",
          categories: [],
          trade: "all",
          contact: "all",
          offer: "all",
          sort: "amount",
        },
        "2026-05-01",
      ).map(({ id }) => id),
    ).toEqual(["newer", "older"]);
    expect(expenseTotals(expenses, "2026-05-01")).toMatchObject({
      total: 40,
      overdueTotal: 15,
      hasRejected: true,
      byStatus: { offen: 15, bezahlt: 25 },
      byBankStatus: { einzureichen: 15, abgelehnt: 25 },
    });
    expect(expenseTotals(expenses, "2026-05-01").bySource).toEqual(
      new Map([
        ["bank", 15],
        [null, 25],
      ]),
    );
  });
});
