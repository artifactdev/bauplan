import { expenseDocumentLinks } from "@/lib/expenses";
import { DIARY_LINK_TABLES, parseDiaryIds, parseDiarySubtaskLinks } from "@/lib/diary";
import { parseTaskChecklist } from "@/lib/tasks";
import type { TableName } from "@/lib/schema";
import type { SqliteDb } from "./sqlite-db";

const PROJECT_REFERENCES: Partial<Record<TableName, { column: string; table: TableName }[]>> = {
  cost_items: [{ column: "trade_id", table: "trades" }],
  offers: [
    { column: "trade_id", table: "trades" },
    { column: "cost_item_id", table: "cost_items" },
    { column: "document_id", table: "documents" },
    { column: "contact_id", table: "contacts" },
  ],
  invoices: [
    { column: "trade_id", table: "trades" },
    { column: "cost_item_id", table: "cost_items" },
    { column: "document_id", table: "documents" },
    { column: "contact_id", table: "contacts" },
  ],
  documents: [
    { column: "trade_id", table: "trades" },
    { column: "task_id", table: "tasks" },
    { column: "cost_item_id", table: "cost_items" },
  ],
  tasks: [
    { column: "trade_id", table: "trades" },
    { column: "cost_item_id", table: "cost_items" },
    { column: "document_id", table: "documents" },
  ],
  events: [{ column: "trade_id", table: "trades" }],
  ideas: [
    { column: "document_id", table: "documents" },
    { column: "trade_id", table: "trades" },
  ],
  idea_images: [{ column: "idea_id", table: "ideas" }],
  contacts: [{ column: "trade_id", table: "trades" }],
  expenses: [
    { column: "contact_id", table: "contacts" },
    { column: "offer_id", table: "offers" },
    { column: "trade_id", table: "trades" },
    { column: "cost_item_id", table: "cost_items" },
    { column: "document_id", table: "documents" },
    { column: "budget_pot_id", table: "budget_pots" },
  ],
  funding_entries: [{ column: "budget_pot_id", table: "budget_pots" }],
  account_transfers: [
    { column: "from_pot_id", table: "budget_pots" },
    { column: "to_pot_id", table: "budget_pots" },
  ],
  credit_terms: [{ column: "budget_pot_id", table: "budget_pots" }],
  diary_media: [{ column: "diary_entry_id", table: "diary_entries" }],
};

export function assertWeatherLocation(row: Record<string, unknown>) {
  const latitude = row["weather_latitude"] ?? null;
  const longitude = row["weather_longitude"] ?? null;
  const name = row["weather_location_name"] ?? null;
  if (latitude === null && longitude === null && name === null) return;
  if (
    typeof latitude !== "number" ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    typeof longitude !== "number" ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180 ||
    (name !== null && (typeof name !== "string" || name.length > 200))
  )
    throw new Error("diary.invalid_weather_location");
}

export function assertProjectReferences(
  db: SqliteDb,
  table: TableName,
  row: Record<string, unknown>,
  projectId: string,
) {
  const project = db.prepare("SELECT id FROM projects WHERE id = ?").get(projectId);
  if (!project) throw new Error("projects.not_found");
  if (row["project_id"] != null && row["project_id"] !== projectId)
    throw new Error("projects.row_not_in_project");
  for (const reference of PROJECT_REFERENCES[table] ?? []) {
    const id = row[reference.column];
    if (id == null || id === "") continue;
    if (typeof id !== "string") throw new Error("projects.related_record_not_in_project");
    const related = db.prepare(`SELECT project_id FROM ${reference.table} WHERE id = ?`).get(id);
    if (related?.["project_id"] !== projectId)
      throw new Error("projects.related_record_not_in_project");
  }

  if (table === "expenses") {
    const links = expenseDocumentLinks(row["document_links"]);
    for (const link of links) {
      if (link.document_id === row["document_id"]) throw new Error("expenses.invalid_documents");
      const related = db
        .prepare("SELECT project_id FROM documents WHERE id = ?")
        .get(link.document_id);
      if (related?.["project_id"] !== projectId)
        throw new Error("projects.related_record_not_in_project");
    }
  }
  if (table === "diary_entries") {
    for (const [column, relatedTable] of Object.entries(DIARY_LINK_TABLES)) {
      for (const id of parseDiaryIds(row[column])) {
        const related = db.prepare(`SELECT project_id FROM ${relatedTable} WHERE id = ?`).get(id);
        if (related?.["project_id"] !== projectId)
          throw new Error("projects.related_record_not_in_project");
      }
      for (const link of parseDiarySubtaskLinks(row["subtask_links"])) {
        const task = db
          .prepare("SELECT project_id, checklist FROM tasks WHERE id = ?")
          .get(link.task_id);
        if (task?.["project_id"] !== projectId)
          throw new Error("projects.related_record_not_in_project");
        if (!parseTaskChecklist(task["checklist"]).some((item) => item.id === link.subtask_id))
          throw new Error("diary.invalid_links");
      }
    }
  }
}
