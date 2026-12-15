import { parseTaskChecklist } from "./tasks";
import { parseDependencies } from "./task-dependencies";
import {
  DIARY_LINK_TABLES,
  parseDiarySubtaskLinks,
  serializeDiaryIds,
  serializeDiaryWeather,
} from "./diary";

// Shared data model; SQLite creates and updates these tables at startup.

// Private account metadata must not be included in TABLES or Workspace.
export const PAPERLESS_TABLES = {
  app_paperless_access: ["user_id"],
  app_paperless_auto_import: [
    "user_id",
    "instance_id",
    "tag_id",
    "revision",
    "page",
    "next_run",
    "lease_until",
    "last_run",
    "imported",
    "skipped",
    "failed",
    "error",
  ],
  app_paperless_config: ["id", "instance_id", "enabled", "api_url", "browser_url"],
  app_paperless_credentials: ["user_id", "instance_id", "ciphertext"],
  app_paperless_links: [
    "document_id",
    "instance_id",
    "remote_id",
    "direction",
    "linked_at",
    "checksum",
    "browser_url",
  ],
  app_paperless_jobs: [
    "id",
    "document_id",
    "instance_id",
    "user_id",
    "metadata",
    "state",
    "task_id",
    "error",
    "created_at",
    "updated_at",
    "checksum",
  ],
  app_paperless_checks: ["user_id", "document_id", "state", "checked_at", "last_verified_at"],
} as const;
export const PAPERLESS_ACCESS_DDL = `
CREATE TABLE IF NOT EXISTS app_paperless_access (user_id TEXT PRIMARY KEY);
`;
export const PAPERLESS_AUTO_IMPORT_DDL = `
CREATE TABLE IF NOT EXISTS app_paperless_auto_import (
 user_id TEXT PRIMARY KEY, instance_id TEXT NOT NULL, tag_id INTEGER NOT NULL CHECK(tag_id > 0),
 revision TEXT NOT NULL, page INTEGER NOT NULL DEFAULT 1, next_run TEXT NOT NULL,
 lease_until TEXT, last_run TEXT, imported INTEGER NOT NULL DEFAULT 0,
 skipped INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, error TEXT
);
`;
// SQLite basename(): strips everything up to the last "/".
const sqlBasename = (column: string) =>
  `replace(${column}, rtrim(${column}, replace(${column}, '/', '')), '')`;
export const PAPERLESS_FILE_GUARD_DDL = `
CREATE TRIGGER IF NOT EXISTS paperless_document_file_guard BEFORE UPDATE OF storage_path ON documents
 WHEN OLD.storage_path IS NOT NEW.storage_path AND (
 (EXISTS(SELECT 1 FROM app_paperless_links WHERE document_id = OLD.id)
 AND ${sqlBasename("NEW.storage_path")} IS NOT ${sqlBasename("OLD.storage_path")}) OR
 EXISTS(SELECT 1 FROM app_paperless_jobs WHERE document_id = OLD.id
 AND state IN ('queued','transferring','processing','unknown','paused')))
 BEGIN SELECT RAISE(ABORT, 'paperless.errors.active_transfer'); END;
`;
export const PAPERLESS_DDL = `
CREATE TABLE IF NOT EXISTS app_paperless_config (
 id INTEGER PRIMARY KEY CHECK(id = 1), instance_id TEXT NOT NULL, enabled INTEGER NOT NULL,
 api_url TEXT NOT NULL, browser_url TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_paperless_credentials (
 user_id TEXT PRIMARY KEY, instance_id TEXT NOT NULL, ciphertext TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_paperless_links (
 document_id TEXT PRIMARY KEY, instance_id TEXT NOT NULL, remote_id INTEGER NOT NULL CHECK(remote_id > 0),
 direction TEXT NOT NULL CHECK(direction IN ('import','export')), linked_at TEXT NOT NULL, checksum TEXT NOT NULL,
 browser_url TEXT NOT NULL,
 UNIQUE(instance_id, remote_id)
);
CREATE TABLE IF NOT EXISTS app_paperless_jobs (
 id TEXT PRIMARY KEY, document_id TEXT NOT NULL UNIQUE, instance_id TEXT NOT NULL,
 user_id TEXT, metadata TEXT NOT NULL, state TEXT NOT NULL, task_id TEXT, error TEXT,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, checksum TEXT
);
CREATE TABLE IF NOT EXISTS app_paperless_checks (
 user_id TEXT NOT NULL, document_id TEXT NOT NULL, state TEXT NOT NULL,
 checked_at TEXT NOT NULL, last_verified_at TEXT, PRIMARY KEY(user_id, document_id)
);
CREATE TRIGGER IF NOT EXISTS paperless_document_delete_guard BEFORE DELETE ON documents
 WHEN EXISTS(SELECT 1 FROM app_paperless_jobs WHERE document_id = OLD.id
 AND state IN ('queued','transferring','processing','unknown','paused'))
 BEGIN SELECT RAISE(ABORT, 'paperless.errors.active_transfer'); END;
CREATE TRIGGER IF NOT EXISTS paperless_document_cleanup AFTER DELETE ON documents
 BEGIN
 DELETE FROM app_paperless_links WHERE document_id = OLD.id;
 DELETE FROM app_paperless_jobs WHERE document_id = OLD.id;
 DELETE FROM app_paperless_checks WHERE document_id = OLD.id;
 END;
${PAPERLESS_FILE_GUARD_DDL}`;
export const PUSH_DDL = `
CREATE TABLE IF NOT EXISTS app_push_subscriptions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, session_hash TEXT NOT NULL,
  endpoint TEXT UNIQUE NOT NULL, subscription TEXT NOT NULL, language TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_push_jobs (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, resource_table TEXT NOT NULL, resource_id TEXT NOT NULL,
  recipient TEXT, version TEXT NOT NULL, due_at TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_push_deliveries (
  job_id TEXT NOT NULL, subscription_id TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0, next_attempt TEXT NOT NULL, lease_until TEXT,
  PRIMARY KEY (job_id, subscription_id)
);
CREATE INDEX IF NOT EXISTS app_push_user ON app_push_subscriptions(user_id);
`;
export const USER_APPEARANCE_TABLE = "app_user_appearance";
export const USER_NAVIGATION_TABLE = "app_user_navigation";
export const USER_NAVIGATION_DDL = `CREATE TABLE IF NOT EXISTS ${USER_NAVIGATION_TABLE} (
  user_id TEXT PRIMARY KEY, preferences TEXT NOT NULL
)`;
export const USER_ANALYSIS_VIEWS_TABLE = "app_user_analysis_views";
export const USER_ANALYSIS_VIEWS_DDL = `CREATE TABLE IF NOT EXISTS ${USER_ANALYSIS_VIEWS_TABLE} (
  user_id TEXT PRIMARY KEY, views TEXT NOT NULL
)`;
export const USER_APPEARANCE_DDL = `CREATE TABLE IF NOT EXISTS ${USER_APPEARANCE_TABLE} (
  user_id TEXT PRIMARY KEY, palette TEXT NOT NULL, mode TEXT NOT NULL
)`;
export const SYNC_OPERATIONS_DDL = `CREATE TABLE IF NOT EXISTS app_sync_operations (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, applied_at TEXT NOT NULL
)`;

export const TABLES = {
  projects: [
    "name",
    "address",
    "total_budget",
    "start_date",
    "end_date",
    "link_previews_enabled",
    "weather_latitude",
    "weather_longitude",
    "weather_location_name",
  ],
  trades: ["project_id", "name", "budget", "color"],
  cost_items: ["project_id", "trade_id", "title", "description", "planned"],
  offers: [
    "project_id",
    "trade_id",
    "cost_item_id",
    "document_id",
    "contact_id",
    "requested_date",
    "contractor",
    "title",
    "amount",
    "offer_date",
    "valid_until",
    "status",
    "notes",
  ],
  invoices: [
    "project_id",
    "trade_id",
    "cost_item_id",
    "document_id",
    "contact_id",
    "contractor",
    "title",
    "amount",
    "invoice_date",
    "due_date",
    "paid",
    "payment_date",
    "budget_pot_id",
  ],
  documents: [
    "project_id",
    "name",
    "category",
    "tags",
    "description",
    "storage_path",
    "mime_type",
    "size",
    "trade_id",
    "task_id",
    "cost_item_id",
  ],
  tasks: [
    "project_id",
    "title",
    "assignee_id",
    "trade_id",
    "phase",
    "priority",
    "status",
    "start_date",
    "due_date",
    "completed_at",
    "completed_on",
    "notes",
    "cost_item_id",
    "document_id",
    "checklist",
    "dependencies",
  ],
  events: [
    "project_id",
    "title",
    "event_date",
    "start_time",
    "end_date",
    "end_time",
    "kind",
    "trade_id",
    "notes",
    "caldav_uid",
    "caldav_data",
    "work_completed",
  ],
  diary_entries: [
    "project_id",
    "entry_date",
    "title",
    "weather_snapshot",
    "work_done",
    "progress",
    "issues",
    "task_ids",
    "subtask_links",
    "event_ids",
    "trade_ids",
    "offer_ids",
    "payment_ids",
  ],
  diary_media: ["project_id", "diary_entry_id", "name", "storage_path", "mime_type", "size"],
  ideas: [
    "project_id",
    "collection",
    "title",
    "url",
    "document_id",
    "notes",
    "tags",
    "trade_id",
    "room",
    "price",
    "favorite",
  ],
  idea_images: ["project_id", "idea_id", "name", "storage_path", "mime_type", "size", "source"],
  contacts: [
    "project_id",
    "name",
    "company",
    "trade_id",
    "phone",
    "email",
    "address",
    "website",
    "notes",
  ],
  expenses: [
    "project_id",
    "title",
    "vendor",
    "contact_id",
    "offer_id",
    "amount",
    "expense_date",
    "due_date",
    "payment_date",
    "category",
    "trade_id",
    "cost_item_id",
    "document_id",
    "document_links",
    "status",
    "bank_status",
    "notes",
    "budget_pot_id",
  ],
  budget_pots: ["project_id", "name", "deducts_from_budget", "notes"],
  funding_entries: ["project_id", "budget_pot_id", "amount", "received_date", "notes"],
  account_transfers: ["project_id", "from_pot_id", "to_pot_id", "amount", "transfer_date", "notes"],
  credit_terms: [
    "project_id",
    "budget_pot_id",
    "total_credit",
    "annual_rate",
    "interest_free_start",
    "interest_free_end",
    "repayment_start",
    "commitment_rate",
    "commitment_free_end",
    "repayment_months",
    "day_basis",
    "effective_rate",
    "fixed_rate_end",
    "payout_rate",
    "net_credit",
    "repayment_rate",
    "monthly_installment",
    "repayment_count",
    "first_installment_date",
    "commitment_start",
    "assumed_full_draw_date",
  ],
  credit_repayments: ["project_id", "amount", "repayment_date", "notes"],
} as const;

export type TableName = keyof typeof TABLES;
export const TABLE_NAMES = Object.keys(TABLES) as TableName[];

export const NUMERIC_COLS = new Set([
  "weather_latitude",
  "weather_longitude",
  "total_budget",
  "budget",
  "planned",
  "amount",
  "size",
  "price",
  "total_credit",
  "annual_rate",
  "commitment_rate",
  "repayment_months",
  "day_basis",
  "effective_rate",
  "payout_rate",
  "net_credit",
  "repayment_rate",
  "monthly_installment",
  "repayment_count",
]);
export const BOOL_COLS = new Set([
  "paid",
  "favorite",
  "deducts_from_budget",
  "link_previews_enabled",
  "work_completed",
]);

type Base = { id: string; created_at?: string; project_id?: string | null };
export type Project = Base & {
  name: string;
  address: string | null;
  total_budget: number;
  start_date: string | null;
  end_date: string | null;
  link_previews_enabled?: boolean;
  weather_latitude?: number | null;
  weather_longitude?: number | null;
  weather_location_name?: string | null;
};
export type Trade = Base & { name: string; budget: number; color: string | null };
export type CostItem = Base & {
  trade_id: string | null;
  title: string;
  description: string | null;
  planned: number;
};
export type OfferStatus = "requested" | "received" | "accepted" | "rejected";
export type Offer = Base & {
  trade_id: string | null;
  cost_item_id: string | null;
  document_id: string | null;
  contact_id: string | null;
  requested_date: string | null;
  contractor: string;
  title: string | null;
  amount: number;
  offer_date: string | null;
  valid_until?: string | null;
  status: OfferStatus;
  notes: string | null;
};
export type Invoice = Base & {
  trade_id: string | null;
  cost_item_id: string | null;
  document_id: string | null;
  contact_id: string | null;
  contractor: string;
  title: string | null;
  amount: number;
  invoice_date: string | null;
  due_date: string | null;
  paid: boolean;
  payment_date?: string | null;
  budget_pot_id?: string | null;
};
export type Doc = Base & {
  name: string;
  category: string;
  tags: string | null;
  description: string | null;
  storage_path: string | null;
  mime_type: string | null;
  size: number | null;
  trade_id: string | null;
  task_id: string | null;
  cost_item_id: string | null;
};
export type Task = Base & {
  title: string;
  assignee_id: string | null;
  trade_id: string | null;
  phase: string | null;
  priority: "niedrig" | "mittel" | "hoch";
  status: "offen" | "in_arbeit" | "erledigt";
  completed_at?: string | null;
  completed_on?: string | null;
  start_date?: string | null;
  due_date: string | null;
  notes: string | null;
  cost_item_id: string | null;
  document_id: string | null;
  checklist?: string | null;
  dependencies?: string | null;
};
export type CalEvent = Base & {
  title: string;
  event_date: string;
  start_time: string | null;
  end_date: string | null;
  end_time: string | null;
  kind: "termin" | "frist" | "arbeit";
  work_completed?: boolean | null;
  trade_id: string | null;
  notes: string | null;
  caldav_uid?: string | null;
  caldav_data?: string | null;
};
export type DiaryEntry = Base & {
  entry_date: string;
  title: string;
  weather_snapshot: string | null;
  work_done: string | null;
  progress: string | null;
  issues: string | null;
  task_ids: string | null;
  subtask_links?: string | null;
  event_ids: string | null;
  trade_ids: string | null;
  offer_ids?: string | null;
  payment_ids?: string | null;
};
export type DiaryMedia = Base & {
  diary_entry_id: string;
  name: string;
  storage_path: string | null;
  mime_type: string | null;
  size: number | null;
};

export type ExpenseStatus = "offen" | "bezahlt" | "eingereicht" | "erstattet" | "abgelehnt";
export type BankSubmissionStatus =
  "nicht_festgelegt" | "einzureichen" | "eingereicht" | "ausgezahlt" | "abgelehnt";
export type Expense = Base & {
  title: string;
  vendor: string | null;
  contact_id?: string | null;
  offer_id?: string | null;
  amount: number;
  expense_date: string | null;
  due_date?: string | null;
  payment_date?: string | null;
  category: string | null;
  trade_id: string | null;
  cost_item_id: string | null;
  document_id: string | null;
  document_links?: string | null;
  status: ExpenseStatus;
  bank_status?: BankSubmissionStatus | null;
  notes: string | null;
  budget_pot_id?: string | null;
};
/** Payment source (e.g. "Bank", "Privat"); only sources with deducts_from_budget count against the total budget. */
export type BudgetPot = Base & { name: string; deducts_from_budget: boolean; notes: string | null };
/**
 * Money moved between two payment sources, e.g. from the bank budget to a joint account. It stays
 * inside the total budget and is not an expense, but money drawn from the credit source starts
 * accruing interest on the transfer date.
 */
export type AccountTransfer = Base & {
  from_pot_id: string;
  to_pot_id: string;
  amount: number;
  transfer_date: string;
  notes: string | null;
};
export type CreditTerms = Base & {
  budget_pot_id: string | null;
  total_credit: number;
  annual_rate: number;
  interest_free_start: string | null;
  interest_free_end: string | null;
  repayment_start: string | null;
  commitment_rate: number;
  commitment_free_end: string | null;
  repayment_months: number | null;
  /** 30 = 30/360 (30 interest days per month, pro rata from the booking date), 360 = act/360, 365 = act/365. */
  day_basis: 30 | 360 | 365;
  effective_rate?: number | null;
  fixed_rate_end?: string | null;
  payout_rate?: number | null;
  net_credit?: number | null;
  repayment_rate?: number | null;
  monthly_installment?: number | null;
  repayment_count?: number | null;
  first_installment_date?: string | null;
  commitment_start?: string | null;
  /** Optional assumption: the not yet drawn rest is drawn on this date (forecast only). */
  assumed_full_draw_date?: string | null;
};
export type CreditRepayment = Base & {
  amount: number;
  repayment_date: string;
  notes: string | null;
};
export const EXPENSE_CATEGORIES = [
  "Handwerker",
  "Baumarkt",
  "Material",
  "Werkzeug",
  "Entsorgung",
  "Gebühren",
  "Transport",
  "Verpflegung",
  "Sonstiges",
];
export const DEFAULT_COST_ITEM_TITLES = ["Anschaffung", "Rückbau"] as const;

export type Idea = Base & {
  collection: string;
  title: string;
  url: string | null;
  document_id: string | null;
  notes: string | null;
  tags: string | null;
  trade_id: string | null;
  room: string | null;
  price: number | null;
  favorite: boolean;
};

/** Image owned by an idea; stored under collections/ and never listed as a document. */
export type IdeaImage = Base & {
  idea_id: string;
  name: string;
  storage_path: string | null;
  mime_type: string | null;
  size: number | null;
  source?: "upload" | "link_preview";
};

export type Contact = Base & {
  name: string;
  company: string | null;
  trade_id: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  website: string | null;
  notes: string | null;
};

export type Workspace = {
  contacts: Contact[];
  projects: Project[];
  trades: Trade[];
  cost_items: CostItem[];
  offers: Offer[];
  invoices: Invoice[];
  documents: Doc[];
  tasks: Task[];
  events: CalEvent[];
  diary_entries: DiaryEntry[];
  diary_media: DiaryMedia[];
  ideas: Idea[];
  idea_images: IdeaImage[];
  expenses: Expense[];
  budget_pots: BudgetPot[];
  funding_entries: FundingEntry[];
  account_transfers: AccountTransfer[];
  credit_terms: CreditTerms[];
  credit_repayments: CreditRepayment[];
};

export type FundingEntry = Base & {
  budget_pot_id: string;
  amount: number;
  received_date: string;
  notes: string | null;
};

export const DOC_CATEGORIES = [
  "Angebot",
  "Rechnung",
  "Vertrag",
  "Plan",
  "Datenblatt",
  "Foto",
  "Beleg",
  "Sonstiges",
];
export const PHASES = ["Planung", "Rückbau", "Rohinstallation", "Innenausbau", "Abschluss"];

/** Sanitize an incoming row to only known columns with normalized types. */
export function cleanRow(table: TableName, row: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const col of TABLES[table] as readonly string[]) {
    if (!(col in row)) continue;
    let v = row[col];
    if (v === "" || v === undefined) v = null;
    if (v !== null && NUMERIC_COLS.has(col)) {
      if (table === "projects" && (col === "weather_latitude" || col === "weather_longitude")) {
        v = Number(v);
        if (!Number.isFinite(v)) throw new Error("diary.invalid_weather_location");
      } else {
        v = Number(v) || 0;
      }
    }
    if (BOOL_COLS.has(col)) v = Boolean(v);
    if (table === "tasks" && col === "checklist")
      v = v === null ? null : JSON.stringify(parseTaskChecklist(v));
    if (table === "tasks" && col === "dependencies")
      v = v === null ? null : JSON.stringify(parseDependencies(v));
    if (table === "diary_entries" && col in DIARY_LINK_TABLES) v = serializeDiaryIds(v);
    if (table === "diary_entries" && col === "subtask_links")
      v = JSON.stringify(parseDiarySubtaskLinks(v));
    if (table === "diary_entries" && col === "weather_snapshot") v = serializeDiaryWeather(v);
    out[col] = v;
  }
  return out;
}
