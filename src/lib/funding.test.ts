import { describe, expect, it } from "vitest";
import { bankFundedPayments, summarize } from "./calc";
import { validateAccountTransfer, validateFundingEntry } from "./funding";
import type { AccountTransfer, BudgetPot, Expense, FundingEntry } from "./schema";

const pots: BudgetPot[] = [
  { id: "bank", name: "Bank", deducts_from_budget: true, notes: null },
  { id: "grandma", name: "Oma", deducts_from_budget: true, notes: null },
  { id: "private", name: "Private", deducts_from_budget: false, notes: null },
];
const funding: FundingEntry = {
  id: "funding",
  budget_pot_id: "grandma",
  amount: 10000,
  received_date: "2026-01-01",
  notes: null,
};
const expense: Expense = {
  id: "expense",
  title: "Work",
  vendor: null,
  amount: 3000,
  status: "bezahlt",
  expense_date: "2026-01-02",
  budget_pot_id: "grandma",
  cost_item_id: "cost",
  trade_id: null,
  document_id: null,
  category: "Material",
  notes: null,
};
const workspace = {
  projects: [
    {
      id: "project",
      name: "Home",
      total_budget: 100000,
      address: null,
      start_date: null,
      end_date: null,
    },
  ],
  cost_items: [{ id: "cost", title: "Work", planned: 0, trade_id: null, description: null }],
  offers: [],
  invoices: [],
  budget_pots: pots,
  expenses: [expense],
  funding_entries: [funding],
  account_transfers: [] as AccountTransfer[],
};

describe("additional project funding", () => {
  it("adds received funds to the initial bank budget and deducts expenses exactly once", () => {
    const result = summarize(workspace);
    expect(result.bankBudget).toBe(100000);
    expect(result.additionalFunding).toBe(10000);
    expect(result.budget).toBe(110000);
    expect(result.paid).toBe(3000);
    expect(result.expected).toBe(3000);
    expect(result.remaining).toBe(107000);
    expect(result.pots.find((source) => source.id === "grandma")).toMatchObject({
      received: 10000,
      spent: 3000,
      paid: 3000,
      remaining: 7000,
    });
  });

  it("supports multiple incoming payments from the same source, edits and deletion", () => {
    expect(
      summarize({
        ...workspace,
        funding_entries: [funding, { ...funding, id: "second", amount: 500 }],
      }).budget,
    ).toBe(110500);
    expect(
      summarize({ ...workspace, funding_entries: [{ ...funding, amount: 8000 }] }).budget,
    ).toBe(108000);
    expect(summarize({ ...workspace, funding_entries: [] }).budget).toBe(100000);
    expect(summarize({ ...workspace, funding_entries: [] }).paid).toBe(3000);
  });

  it("keeps donation-funded payments out of the selected bank loan drawdowns", () => {
    expect(bankFundedPayments([], workspace.expenses, "bank")).toEqual([]);
    expect(
      bankFundedPayments(
        [],
        [...workspace.expenses, { ...expense, id: "bank-expense", budget_pot_id: "bank" }],
        "bank",
      ),
    ).toEqual([{ amount: 3000, date: "2026-01-02", actual: true }]);
  });

  it("preserves cost-item and payment-source eligibility and counts open spending only as forecast", () => {
    const result = summarize({
      ...workspace,
      expenses: [
        { ...expense, status: "offen" },
        { ...expense, id: "unassigned", cost_item_id: null, amount: 500 },
        { ...expense, id: "private", budget_pot_id: "private", amount: 100 },
      ],
    });
    expect(result.budget).toBe(110000);
    expect(result.remaining).toBe(107000);
    expect(result.paid).toBe(0);
    expect(result.open).toBe(3000);
    expect(result.pots.find((source) => source.id === "grandma")?.remaining).toBe(6500);
  });

  it("supports older workspaces without funding and reports overspent sources", () => {
    expect(
      summarize({
        projects: workspace.projects,
        cost_items: workspace.cost_items,
        offers: [],
        invoices: [],
      }).budget,
    ).toBe(100000);
    expect(
      summarize({ ...workspace, expenses: [{ ...expense, amount: 12000 }] }).pots.find(
        (source) => source.id === "grandma",
      )?.remaining,
    ).toBe(-2000);
  });

  it("validates amount, actual calendar date and a budget-counting payment source", () => {
    expect(() => validateFundingEntry({ ...funding }, pots)).not.toThrow();
    for (const amount of [0, -1, NaN, Infinity, "no amount"])
      expect(() => validateFundingEntry({ ...funding, amount }, pots)).toThrow(
        "funding.invalid_amount",
      );
    for (const received_date of ["", null, "2026-02-30", "2026-13-01", "not a date"])
      expect(() => validateFundingEntry({ ...funding, received_date }, pots)).toThrow(
        "funding.invalid_date",
      );
    for (const budget_pot_id of ["private", "missing", null])
      expect(() => validateFundingEntry({ ...funding, budget_pot_id }, pots)).toThrow(
        "funding.invalid_source",
      );
  });
});

const transfer: AccountTransfer = {
  id: "transfer",
  from_pot_id: "bank",
  to_pot_id: "grandma",
  amount: 12000,
  transfer_date: "2026-02-01",
  notes: null,
};

describe("transfers between payment sources", () => {
  it("keeps the total budget unchanged and credits the target source", () => {
    const result = summarize({ ...workspace, account_transfers: [transfer] });
    expect(result.budget).toBe(110000);
    expect(result.remaining).toBe(107000);
    expect(result.pots.find((source) => source.id === "bank")).toMatchObject({
      transferredOut: 12000,
      remaining: -12000,
    });
    expect(result.pots.find((source) => source.id === "grandma")).toMatchObject({
      received: 10000,
      transferredIn: 12000,
      spent: 3000,
      remaining: 19000,
    });
  });

  it("treats money drawn from the bank source as a credit drawdown without an expense", () => {
    expect(bankFundedPayments([], [], "bank", [transfer], "2026-03-01")).toEqual([
      { amount: 12000, date: "2026-02-01", actual: true },
    ]);
    expect(bankFundedPayments([], [], "bank", [transfer], "2026-01-15")).toEqual([
      { amount: 12000, date: "2026-02-01", actual: false },
    ]);
    expect(bankFundedPayments([], [], "other", [transfer], "2026-03-01")).toEqual([]);
  });

  it("does not create a second drawdown for expenses paid from the target source", () => {
    const jointExpense = { ...expense, id: "joint", budget_pot_id: "grandma" };
    const payments = bankFundedPayments([], [jointExpense], "bank", [transfer], "2026-03-01");
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ amount: 12000, date: "2026-02-01" });
  });

  it("validates amount and date and accepts sources without a budget deduction", () => {
    expect(() => validateAccountTransfer({ ...transfer }, pots)).not.toThrow();
    // The target keeps the money inside the project, so it does not need to deduct from the budget.
    expect(() =>
      validateAccountTransfer({ ...transfer, from_pot_id: "bank", to_pot_id: "private" }, pots),
    ).not.toThrow();
    expect(() =>
      validateAccountTransfer({ ...transfer, from_pot_id: "private", to_pot_id: "grandma" }, pots),
    ).not.toThrow();
    for (const amount of [0, -1, NaN, Infinity, "no amount"])
      expect(() => validateAccountTransfer({ ...transfer, amount }, pots)).toThrow(
        "transfer.invalid_amount",
      );
    for (const transfer_date of ["", null, "2026-02-30", "2026-13-01", "not a date"])
      expect(() => validateAccountTransfer({ ...transfer, transfer_date }, pots)).toThrow(
        "transfer.invalid_date",
      );
    for (const [from_pot_id, to_pot_id] of [
      ["bank", "bank"],
      ["missing", "grandma"],
      ["bank", null],
    ])
      expect(() => validateAccountTransfer({ ...transfer, from_pot_id, to_pot_id }, pots)).toThrow(
        "transfer.invalid_pots",
      );
  });
});
