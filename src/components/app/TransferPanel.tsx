import { useState } from "react";
import { ArrowRight, Pencil, Plus, Trash2 } from "lucide-react";
import { tr } from "@/i18n";
import { useMutations, useWorkspace } from "@/hooks/use-workspace";
import { eur, fmtDate, todayISO } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { EntityDialog } from "./EntityDialog";
import { Empty, Panel } from "./ui-bits";

export function TransferPanel() {
  const { ws } = useWorkspace();
  const { create, update, remove } = useMutations();
  const [dialog, setDialog] = useState<{ id?: string; initial: Record<string, unknown> } | null>(
    null,
  );
  const pots = ws.budget_pots;
  // A transfer may target any payment source: the money stays inside the project, so the target
  // does not have to deduct from the total budget. Only the source decides whether interest runs.
  const bank =
    pots.find((pot) => pot.name.trim().toLocaleLowerCase() === "bank") ??
    pots.find((pot) => pot.id === ws.credit_terms?.[0]?.budget_pot_id);
  const potName = (id: string) =>
    pots.find((pot) => pot.id === id)?.name ?? tr("expenses.no_source");
  const transfers = [...(ws.account_transfers ?? [])].sort((a, b) =>
    b.transfer_date.localeCompare(a.transfer_date),
  );
  const options = pots.map((pot) => ({ value: pot.id, label: pot.name }));

  return (
    <Panel
      title={tr("transfer.title")}
      className="my-4"
      action={
        <Button
          size="sm"
          variant="outline"
          disabled={pots.length < 2}
          onClick={() =>
            setDialog({
              initial: { from_pot_id: bank?.id ?? pots[0]?.id ?? "", transfer_date: todayISO() },
            })
          }
        >
          <Plus data-icon="inline-start" />
          {tr("transfer.add")}
        </Button>
      }
    >
      <p className="mb-4 text-sm text-muted-foreground">{tr("transfer.explanation")}</p>
      {pots.length < 2 && (
        <p className="mb-4 text-sm text-muted-foreground">{tr("transfer.need_sources")}</p>
      )}
      {transfers.length ? (
        <ul className="divide-y">
          {transfers.map((entry) => (
            <li key={entry.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 break-words font-medium">
                  <span>{potName(entry.from_pot_id)}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span>{potName(entry.to_pot_id)}</span>
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {fmtDate(entry.transfer_date)}
                </div>
                {entry.notes && (
                  <p className="mt-1 break-words text-sm text-muted-foreground">{entry.notes}</p>
                )}
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <span className="font-medium tabular">{eur(entry.amount)}</span>
                <div className="flex">
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={tr("transfer.edit")}
                    onClick={() => setDialog({ id: entry.id, initial: { ...entry } })}
                  >
                    <Pencil data-icon="inline-start" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={tr("transfer.delete")}
                    onClick={() =>
                      confirm(tr("transfer.confirm_delete")) &&
                      remove.mutate({ table: "account_transfers", id: entry.id })
                    }
                  >
                    <Trash2 data-icon="inline-start" />
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>{tr("transfer.empty")}</Empty>
      )}
      <EntityDialog
        open={!!dialog}
        onOpenChange={(open) => !open && setDialog(null)}
        title={dialog?.id ? tr("transfer.edit") : tr("transfer.add")}
        fields={[
          {
            name: "from_pot_id",
            label: tr("transfer.from"),
            type: "select",
            required: true,
            options,
          },
          {
            name: "to_pot_id",
            label: tr("transfer.to"),
            type: "select",
            required: true,
            options,
          },
          { name: "amount", label: tr("transfer.amount"), type: "number", required: true },
          { name: "transfer_date", label: tr("transfer.date"), type: "date", required: true },
          { name: "notes", label: tr("shared.notes"), type: "textarea", full: true },
        ]}
        initial={dialog?.initial}
        onSubmit={(values) => {
          if (!Number.isFinite(Number(values["amount"])) || Number(values["amount"]) <= 0)
            throw new Error(tr("transfer.invalid_amount"));
          if (!values["transfer_date"]) throw new Error(tr("transfer.invalid_date"));
          if (
            !values["from_pot_id"] ||
            !values["to_pot_id"] ||
            values["from_pot_id"] === values["to_pot_id"]
          )
            throw new Error(tr("transfer.invalid_pots"));
          return dialog?.id
            ? update.mutateAsync({ table: "account_transfers", id: dialog.id, patch: values })
            : create.mutateAsync({ table: "account_transfers", row: values });
        }}
      />
    </Panel>
  );
}
