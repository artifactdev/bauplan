import type { BudgetPot } from "./schema";

function isValidDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(new Date(value).getTime()) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}

/** The "Bank" source always counts towards the budget, even if its switch was turned off. */
function countsAsBudget(pot: Pick<BudgetPot, "name" | "deducts_from_budget">) {
  return pot.deducts_from_budget || pot.name.trim().toLocaleLowerCase() === "bank";
}

export function validateFundingEntry(
  values: Record<string, unknown>,
  pots: Pick<BudgetPot, "id" | "deducts_from_budget">[],
) {
  const amount = Number(values["amount"]);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("funding.invalid_amount");
  const date = values["received_date"];
  if (!isValidDate(date)) throw new Error("funding.invalid_date");
  const source = pots.find((pot) => pot.id === values["budget_pot_id"]);
  if (!source?.deducts_from_budget) throw new Error("funding.invalid_source");
}

/**
 * A transfer only moves money inside the project budget, so both sides must be budget-counting
 * sources. The transfer date may be in the past; it is the date from which bank interest accrues.
 */
export function validateAccountTransfer(
  values: Record<string, unknown>,
  pots: Pick<BudgetPot, "id" | "name" | "deducts_from_budget">[],
) {
  const amount = Number(values["amount"]);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("transfer.invalid_amount");
  if (!isValidDate(values["transfer_date"])) throw new Error("transfer.invalid_date");
  const from = pots.find((pot) => pot.id === values["from_pot_id"]);
  const to = pots.find((pot) => pot.id === values["to_pot_id"]);
  if (!from || !to || from.id === to.id || !countsAsBudget(from) || !countsAsBudget(to))
    throw new Error("transfer.invalid_pots");
}
