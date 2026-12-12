import type { BudgetPot } from "./schema";

function isValidDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(new Date(value).getTime()) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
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
 * A transfer moves money between two payment sources inside the project, so the target does not
 * have to deduct from the total budget. Interest accrues only when the source is the configured
 * credit source; the date may be in the past so it can be corrected retroactively.
 */
export function validateAccountTransfer(
  values: Record<string, unknown>,
  pots: Pick<BudgetPot, "id">[],
) {
  const amount = Number(values["amount"]);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("transfer.invalid_amount");
  if (!isValidDate(values["transfer_date"])) throw new Error("transfer.invalid_date");
  const from = pots.find((pot) => pot.id === values["from_pot_id"]);
  const to = pots.find((pot) => pot.id === values["to_pot_id"]);
  if (!from || !to || from.id === to.id) throw new Error("transfer.invalid_pots");
}
