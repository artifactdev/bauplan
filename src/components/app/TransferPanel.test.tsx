import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import type { AccountTransfer } from "@/lib/schema";
import { TransferPanel } from "./TransferPanel";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  transfers: [] as AccountTransfer[],
}));
vi.mock("@/hooks/use-workspace", () => ({
  useWorkspace: () => ({
    ws: {
      account_transfers: mocks.transfers,
      budget_pots: [
        { id: "bank", name: "Bank", deducts_from_budget: true },
        // The target may keep its budget switch off; the money stays inside the project.
        { id: "joint", name: "Gemeinschaftskonto", deducts_from_budget: false },
      ],
      expenses: [],
      invoices: [],
    },
  }),
  useMutations: () => ({
    create: { mutateAsync: mocks.create },
    update: { mutateAsync: mocks.update },
    remove: { mutate: mocks.remove },
  }),
}));
vi.mock("./ScanBar", () => ({ ScanBar: () => null }));

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  mocks.transfers.length = 0;
  mocks.create.mockResolvedValue({ id: "new" });
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

describe("transfers between payment sources", () => {
  it("moves money from the bank budget to another source without creating an expense", async () => {
    render(<TransferPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Record transfer" }));
    fireEvent.keyDown(screen.getByLabelText("To source"), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "Gemeinschaftskonto" }));
    fireEvent.change(screen.getByLabelText("Amount (€)"), { target: { value: "5000" } });
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith({
        table: "account_transfers",
        row: expect.objectContaining({
          from_pot_id: "bank",
          to_pot_id: "joint",
          amount: "5000",
        }),
      }),
    );
    expect(mocks.create).not.toHaveBeenCalledWith(expect.objectContaining({ table: "expenses" }));
  });

  it("changes the transfer date retroactively so interest is recalculated", async () => {
    mocks.transfers.push({
      id: "transfer",
      from_pot_id: "bank",
      to_pot_id: "joint",
      amount: 5000,
      transfer_date: "2026-01-10",
      notes: null,
    });
    render(<TransferPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Edit transfer" }));
    fireEvent.change(screen.getByLabelText("Transfer date"), {
      target: { value: "2025-12-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith({
        table: "account_transfers",
        id: "transfer",
        patch: expect.objectContaining({ transfer_date: "2025-12-01" }),
      }),
    );
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("rejects transfers to the same source", async () => {
    render(<TransferPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Record transfer" }));
    fireEvent.keyDown(screen.getByLabelText("To source"), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "Bank" }));
    fireEvent.change(screen.getByLabelText("Amount (€)"), { target: { value: "5000" } });
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    expect(mocks.create).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
