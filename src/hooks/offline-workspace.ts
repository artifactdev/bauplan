import { applyChange } from "@/lib/offline-store";
import type { Workspace } from "@/lib/schema";

export const EMPTY_WORKSPACE: Workspace = {
  projects: [],
  trades: [],
  cost_items: [],
  offers: [],
  invoices: [],
  documents: [],
  tasks: [],
  events: [],
  diary_entries: [],
  diary_media: [],
  expenses: [],
  ideas: [],
  idea_images: [],
  contacts: [],
  budget_pots: [],
  funding_entries: [],
  account_transfers: [],
  credit_terms: [],
  credit_repayments: [],
};

export async function mergePendingWorkspace(
  userId: string,
  workspace: Workspace,
  projectId: string,
) {
  const store = await import("@/lib/offline-store");
  const [uploads, changes] = await Promise.all([
    store.listUploads(userId),
    store.listChanges(userId),
  ]);
  let merged = workspace;
  for (const upload of uploads) {
    const uploadProjectId =
      upload.projectId ??
      (typeof upload.meta["project_id"] === "string" ? upload.meta["project_id"] : null);
    if (uploadProjectId && uploadProjectId !== projectId) continue;
    const table = typeof upload.meta["idea_id"] === "string" ? "idea_images" : "documents";
    if (merged[table].some((row) => row.id === upload.id)) continue;
    merged = applyChange(merged, {
      id: upload.id,
      userId,
      sequence: 0,
      table,
      action: "create",
      rowId: upload.id,
      base: null,
      row: upload.meta,
    });
  }
  return changes.reduce((current, change) => {
    if (change.table !== "projects" && change.projectId !== projectId) return current;
    return applyChange(current, change);
  }, merged);
}
