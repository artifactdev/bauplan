// Server-only storage adapters. Import this module only via dynamic import()
// inside server function handlers.
import {
  BOOL_COLS,
  cleanRow,
  NUMERIC_COLS,
  TABLE_NAMES,
  USER_APPEARANCE_TABLE,
  type TableName,
  type Workspace,
  type CalEvent,
  type BudgetPot,
  type Project,
  type Task,
} from "@/lib/schema";
import { TABLES } from "@/lib/schema";
import {
  expenseDocumentLinks,
  expenseDocuments,
  expenseTransition,
  migrateExpenseStatus,
} from "@/lib/expenses";
import { queueAssignment } from "./push-repo";
export { pushRepo } from "./push-repo";
export type { PushDelivery, PushDevice } from "./push-repo";
import { calendarEtag, checkConditions, DavError, type DavConditions } from "./caldav-calendar";
import { appearanceSchema, DEFAULT_APPEARANCE, type Appearance } from "@/lib/appearance";
import { USER_ANALYSIS_VIEWS_TABLE, USER_NAVIGATION_TABLE } from "@/lib/schema";
import { DEFAULT_VIEWS, analysisViewsSchema, type AnalysisViews } from "@/lib/analysis";
import { convertIdeaDocuments, organizeUploads, removeEmptyParent, resolveUpload } from "./uploads";
import { readSqliteFile, safeName } from "./sqlite-files";
import { assertProjectReferences, assertWeatherLocation } from "./project-validation";
export {
  putSqliteFileStream,
  readSqliteFile,
  sqliteFileInfo,
  streamSqliteFile,
} from "./sqlite-files";
import { getSqliteDb, nodeImport, toSql, uploadsDir, uploadsEnv, type SqliteDb } from "./sqlite-db";
export { getSqliteDb } from "./sqlite-db";
export type { SqliteDb } from "./sqlite-db";
import { DEFAULT_DOCUMENT_FOLDER, documentFolder, isSafeStoragePath } from "@/lib/storage-paths";
import { validateAccountTransfer, validateFundingEntry } from "@/lib/funding";
import { parseTaskChecklist, taskCompletionPatch, validateTaskDates } from "@/lib/tasks";
import {
  DIARY_LINK_TABLES,
  DIARY_MEDIA_MIME_TYPES,
  parseDiaryIds,
  parseDiarySubtaskLinks,
  validateDiaryEntry,
  withoutDiarySubtasks,
} from "@/lib/diary";
import { MAX_DIARY_MEDIA_BYTES } from "@/lib/limits";
import {
  incomingDependencies,
  sameConsent,
  validateDependencyGraph,
  withoutDependency,
  type DependencyConsent,
} from "@/lib/task-dependencies";
import {
  parseNavigation,
  navigationSchema,
  DEFAULT_NAVIGATION,
  type NavigationPreferences,
} from "@/lib/navigation";

export interface Repo {
  writeCalendarEvent(
    id: string,
    value: Omit<CalEvent, "id"> | null,
    conditions: DavConditions,
    projectId?: string,
  ): Promise<{ created: boolean; etag: string | null }>;
  readNavigation(userId: string): Promise<NavigationPreferences>;
  writeNavigation(userId: string, value: NavigationPreferences): Promise<void>;
  deleteNavigation(userId: string): Promise<void>;
  readAnalysisViews(userId: string): Promise<AnalysisViews>;
  writeAnalysisViews(userId: string, value: AnalysisViews): Promise<void>;
  deleteAnalysisViews(userId: string): Promise<void>;
  getProjects(): Promise<Project[]>;
  getAll(projectId?: string): Promise<Workspace>;
  getSyncGeneration(): Promise<string>;
  exportBackup(
    maxBytes?: number,
    includeUploads?: boolean,
  ): Promise<{ database: BackupDatabase; files: BackupFile[] }>;
  restoreBackup(
    database: BackupDatabase,
    files: BackupFile[],
    requireNoUsers?: boolean,
    preserveUploads?: boolean,
  ): Promise<void>;
  insert(
    table: TableName,
    row: Record<string, unknown>,
    actorId?: string,
    projectId?: string,
    preserveLegacyExpenseSource?: boolean,
  ): Promise<Record<string, unknown>>;
  update(
    table: TableName,
    id: string,
    patch: Record<string, unknown>,
    actorId?: string,
    projectId?: string,
    preserveLegacyExpenseSource?: boolean,
  ): Promise<void>;
  remove(
    table: TableName,
    id: string,
    projectId?: string,
    dependencyConsent?: DependencyConsent,
  ): Promise<void>;
  attachIdeaPreview(
    projectId: string,
    ideaId: string,
    url: string,
    image: { name: string; storage_path: string; mime_type: string; size: number },
  ): Promise<boolean>;
  /** Stores a file in a folder relative to the uploads root, e.g. documentFolder(category). */
  putFile(name: string, mime: string, bytes: Uint8Array, folder?: string): Promise<string>;
  fileUrl(path: string): Promise<string>;
  deleteFile(path: string): Promise<void>;
  readFile(path: string, maxBytes?: number): Promise<Uint8Array | null>;
  markExpensesSubmitted(
    projectId: string,
    expenses: readonly Record<string, unknown>[],
    documents: readonly Record<string, unknown>[],
  ): Promise<void>;
  readOcrSettings(): Promise<string | null>;
  writeOcrSettings(value: string | null): Promise<void>;
  readAppearance(userId: string): Promise<Appearance>;
  writeAppearance(userId: string, value: Appearance): Promise<void>;
  deleteAppearance(userId: string): Promise<void>;
  applySyncChange(
    userId: string,
    change: SyncChange,
    projectId?: string,
  ): Promise<{
    applied: boolean;
    current: Record<string, string | number | boolean | null> | null;
  }>;
  deleteSyncOperations(userId: string): Promise<void>;
}

export type BackupDatabase = {
  tables: Record<TableName, Record<string, unknown>[]>;
  users: Record<string, unknown>[];
  settings: Record<string, unknown>[];
  appearances: Record<string, unknown>[];
  navigation: Record<string, unknown>[];
  analysisViews?: Record<string, unknown>[];
  syncOperations: Record<string, unknown>[];
  paperless?: {
    config: Record<string, unknown>[];
    links: Record<string, unknown>[];
    jobs: Record<string, unknown>[];
  };
};

export type BackupFile = { name: string; bytes: Uint8Array };

const SYNC_GENERATION_SETTING = "workspace_generation";

export type SyncChange = {
  id: string;
  table: TableName;
  action: "create" | "update" | "delete";
  rowId: string;
  base: Record<string, unknown> | null;
  row: Record<string, unknown> | null;
  dependencyConsent?: DependencyConsent | undefined;
};

function migrateSyncExpense(row: Record<string, unknown> | null) {
  if (!row || "bank_status" in row) return row;
  const status = row["status"];
  if (
    status !== "offen" &&
    status !== "bezahlt" &&
    status !== "eingereicht" &&
    status !== "erstattet" &&
    status !== "abgelehnt"
  )
    throw new Error("expenses.invalid_payment_status");
  return { ...row, ...migrateExpenseStatus(status), document_links: null };
}

function dependencyTasks(d: SqliteDb, projectId?: string) {
  const rows = projectId
    ? d.prepare("SELECT * FROM tasks WHERE project_id = ?").all(projectId)
    : d.prepare("SELECT * FROM tasks").all();
  return rows.map((row) => normalize(row) as Task);
}

function assertTaskDependencies(d: SqliteDb, task: Record<string, unknown>) {
  validateDependencyGraph(
    [
      ...d
        .prepare("SELECT * FROM tasks")
        .all()
        .filter((row) => row["id"] !== task["id"]),
      task,
    ],
    d.prepare("SELECT * FROM events").all(),
  );
}

function pruneDiarySubtasks(
  db: SqliteDb,
  taskId: string,
  remainingIds: ReadonlySet<string>,
  projectId?: string,
) {
  const entries = projectId
    ? db.prepare("SELECT id, subtask_links FROM diary_entries WHERE project_id = ?").all(projectId)
    : db.prepare("SELECT id, subtask_links FROM diary_entries").all();
  for (const entry of entries) {
    const updated = withoutDiarySubtasks(
      { subtask_links: entry["subtask_links"] },
      taskId,
      remainingIds,
    );
    if (updated.subtask_links !== entry["subtask_links"])
      db.prepare("UPDATE diary_entries SET subtask_links = ? WHERE id = ?").run(
        updated.subtask_links,
        entry["id"],
      );
  }
}

export function attachIdeaPreviewInTransaction(
  d: SqliteDb,
  projectId: string,
  ideaId: string,
  url: string,
  image: { name: string; storage_path: string; mime_type: string; size: number },
) {
  d.exec("BEGIN IMMEDIATE");
  try {
    const project = d
      .prepare("SELECT link_previews_enabled FROM projects WHERE id = ?")
      .get(projectId);
    const idea = d
      .prepare("SELECT url, collection, document_id FROM ideas WHERE id = ? AND project_id = ?")
      .get(ideaId, projectId);
    if (!project?.["link_previews_enabled"] || !idea || idea["url"] !== url) {
      d.exec("COMMIT");
      return false;
    }
    const existingImage = d
      .prepare(
        `SELECT id FROM idea_images WHERE idea_id = ? AND
           (source = 'link_preview' OR storage_path IS NOT NULL)
         UNION ALL
         SELECT documents.id FROM ideas
         JOIN documents ON documents.id = ideas.document_id
         WHERE ideas.id = ? AND documents.storage_path IS NOT NULL LIMIT 1`,
      )
      .get(ideaId, ideaId);
    if (existingImage) {
      d.exec("COMMIT");
      return false;
    }

    const row = {
      id: crypto.randomUUID(),
      project_id: projectId,
      idea_id: ideaId,
      name: image.name,
      storage_path: image.storage_path,
      mime_type: image.mime_type,
      size: image.size,
      source: "link_preview",
      created_at: new Date().toISOString(),
    };
    assertProjectReferences(d, "idea_images", row, projectId);
    const keys = Object.keys(row);
    d.prepare(
      `INSERT INTO idea_images (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`,
    ).run(...keys.map((key) => toSql(row[key as keyof typeof row])));
    d.exec("COMMIT");
    return true;
  } catch (error) {
    d.exec("ROLLBACK");
    throw error;
  }
}

export function sqliteRepo(): Repo {
  const db = () => getSqliteDb();
  return {
    async writeCalendarEvent(id, value, conditions, projectId) {
      const d = await db();
      d.exec("BEGIN IMMEDIATE");
      try {
        if (projectId && !d.prepare("SELECT id FROM projects WHERE id = ?").get(projectId))
          throw new DavError(404, "Project not found.");
        const raw = projectId
          ? d.prepare("SELECT * FROM events WHERE id = ? AND project_id = ?").get(id, projectId)
          : d.prepare("SELECT * FROM events WHERE id = ?").get(id);
        const current = raw ? (normalize(raw) as CalEvent) : null;
        checkConditions(current ? calendarEtag(current) : null, conditions);
        if (!value) {
          if (!current) throw new DavError(404, "Appointment not found.");
          if (
            incomingDependencies(dependencyTasks(d, current.project_id ?? undefined), {
              source: "event",
              id,
            }).length
          )
            throw new DavError(409, "This work is a prerequisite. Confirm deletion in Bauplan.");
          if (projectId)
            d.prepare("DELETE FROM events WHERE id = ? AND project_id = ?").run(id, projectId);
          else d.prepare("DELETE FROM events WHERE id = ?").run(id);
          d.exec("COMMIT");
          return { created: false, etag: null };
        }
        if (!current && projectId && d.prepare("SELECT id FROM events WHERE id = ?").get(id))
          throw new DavError(409, "Resource name is already in use.", "no-uid-conflict");
        if (current && (current.caldav_uid || `${id}@bauplan`) !== value.caldav_uid)
          throw new DavError(409, "An appointment's UID cannot change.", "no-uid-conflict");
        const duplicateUid = projectId
          ? d
              .prepare(
                "SELECT id FROM events WHERE project_id = ? AND COALESCE(caldav_uid, id || '@bauplan') = ? AND id != ?",
              )
              .get(projectId, value.caldav_uid, id)
          : d
              .prepare(
                "SELECT id FROM events WHERE COALESCE(caldav_uid, id || '@bauplan') = ? AND id != ?",
              )
              .get(value.caldav_uid, id);
        if (duplicateUid)
          throw new DavError(
            403,
            "An appointment with this UID already exists.",
            "no-uid-conflict",
          );
        const next: CalEvent = {
          ...value,
          id,
          kind: current?.kind || "termin",
          trade_id: current?.trade_id || null,
          work_completed: current?.work_completed ?? false,
          created_at: current?.created_at || new Date().toISOString(),
          project_id:
            projectId ??
            current?.project_id ??
            (d.prepare("SELECT id FROM projects ORDER BY created_at, id LIMIT 1").get()?.["id"] as
              string | undefined) ??
            null,
        };
        if (typeof next.project_id === "string")
          assertProjectReferences(d, "events", next, next.project_id);
        const keys = ["id", "created_at", ...TABLES.events];
        const record: Record<string, unknown> = next;
        d.prepare(
          `INSERT INTO events (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})
          ON CONFLICT(id) DO UPDATE SET ${TABLES.events.map((key) => `${key}=excluded.${key}`).join(",")}`,
        ).run(...keys.map((key) => toSql(record[key])));
        const etag = calendarEtag(next);
        d.exec("COMMIT");
        return { created: !current, etag };
      } catch (error) {
        d.exec("ROLLBACK");
        throw error;
      }
    },
    async readNavigation(userId) {
      const row = (await db())
        .prepare(`SELECT preferences FROM ${USER_NAVIGATION_TABLE} WHERE user_id = ?`)
        .get(userId);
      return row
        ? parseNavigation(JSON.parse(String(row["preferences"])))
        : navigationSchema.parse(DEFAULT_NAVIGATION);
    },
    async writeNavigation(userId, value) {
      const valid = navigationSchema.parse(value);
      (await db())
        .prepare(
          `INSERT INTO ${USER_NAVIGATION_TABLE} (user_id, preferences) VALUES (?, ?)
        ON CONFLICT(user_id) DO UPDATE SET preferences = excluded.preferences`,
        )
        .run(userId, JSON.stringify(valid));
    },
    async deleteNavigation(userId) {
      (await db()).prepare(`DELETE FROM ${USER_NAVIGATION_TABLE} WHERE user_id = ?`).run(userId);
    },
    async readAnalysisViews(userId) {
      const row = (await db())
        .prepare(`SELECT views FROM ${USER_ANALYSIS_VIEWS_TABLE} WHERE user_id = ?`)
        .get(userId);
      if (!row) return structuredClone(DEFAULT_VIEWS);
      const parsed = analysisViewsSchema.safeParse(JSON.parse(String(row["views"])));
      return parsed.success ? parsed.data : structuredClone(DEFAULT_VIEWS);
    },
    async writeAnalysisViews(userId, value) {
      const valid = analysisViewsSchema.parse(value);
      (await db())
        .prepare(
          `INSERT INTO ${USER_ANALYSIS_VIEWS_TABLE} (user_id, views) VALUES (?, ?)
        ON CONFLICT(user_id) DO UPDATE SET views = excluded.views`,
        )
        .run(userId, JSON.stringify(valid));
    },
    async deleteAnalysisViews(userId) {
      (await db())
        .prepare(`DELETE FROM ${USER_ANALYSIS_VIEWS_TABLE} WHERE user_id = ?`)
        .run(userId);
    },
    async readAppearance(userId) {
      const row = (await db())
        .prepare(`SELECT palette, mode FROM ${USER_APPEARANCE_TABLE} WHERE user_id = ?`)
        .get(userId);
      return row ? appearanceSchema.parse(row) : { ...DEFAULT_APPEARANCE };
    },
    async writeAppearance(userId, value) {
      const valid = appearanceSchema.parse(value);
      (await db())
        .prepare(
          `INSERT INTO ${USER_APPEARANCE_TABLE} (user_id, palette, mode) VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET palette = excluded.palette, mode = excluded.mode`,
        )
        .run(userId, valid.primaryColor, valid.mode);
    },
    async deleteAppearance(userId) {
      (await db()).prepare(`DELETE FROM ${USER_APPEARANCE_TABLE} WHERE user_id = ?`).run(userId);
    },
    async applySyncChange(userId, change, projectId) {
      if (change.table === "invoices") throw new Error("expenses.legacy_invoice_write");
      const legacyExpense =
        change.table === "expenses" && change.row !== null && !("bank_status" in change.row);
      if (change.table === "expenses")
        change = {
          ...change,
          base: migrateSyncExpense(change.base),
          row: migrateSyncExpense(change.row),
        };
      const d = await db();
      d.exec("BEGIN IMMEDIATE");
      try {
        const completed = d
          .prepare("SELECT id FROM app_sync_operations WHERE id = ? AND user_id = ?")
          .get(change.id, userId);
        if (completed) {
          d.exec("COMMIT");
          return { applied: true, current: null };
        }
        const existingRow = d
          .prepare(`SELECT * FROM ${change.table} WHERE id = ?`)
          .get(change.rowId);
        const effectiveProjectId =
          projectId ??
          (typeof change.row?.["project_id"] === "string"
            ? change.row["project_id"]
            : typeof change.base?.["project_id"] === "string"
              ? change.base["project_id"]
              : typeof existingRow?.["project_id"] === "string"
                ? existingRow["project_id"]
                : (d.prepare("SELECT id FROM projects ORDER BY created_at, id LIMIT 1").get()?.[
                    "id"
                  ] as string | undefined));
        const raw =
          change.table !== "projects" && effectiveProjectId
            ? d
                .prepare(`SELECT * FROM ${change.table} WHERE id = ? AND project_id = ?`)
                .get(change.rowId, effectiveProjectId)
            : d.prepare(`SELECT * FROM ${change.table} WHERE id = ?`).get(change.rowId);
        const current = raw ? serializeRow(normalize(raw)) : null;
        const base = change.base
          ? {
              ...change.base,
              ...(change.table === "tasks"
                ? {
                    dependencies: change.base["dependencies"] ?? null,
                    completed_at: change.base["completed_at"] ?? null,
                    completed_on: change.base["completed_on"] ?? null,
                  }
                : {}),
              ...(change.table === "events"
                ? { work_completed: change.base["work_completed"] ?? null }
                : {}),
              ...(change.table === "diary_entries"
                ? {
                    offer_ids: change.base["offer_ids"] ?? null,
                    payment_ids: change.base["payment_ids"] ?? null,
                    subtask_links: change.base["subtask_links"] ?? null,
                  }
                : {}),
            }
          : null;
        if (!sameRecord(current, base)) {
          d.exec("ROLLBACK");
          return { applied: false, current };
        }
        if (change.action === "delete") {
          if (change.table === "tasks" || change.table === "events") {
            const incoming = incomingDependencies(dependencyTasks(d, effectiveProjectId), {
              source: change.table === "tasks" ? "task" : "event",
              id: change.rowId,
            });
            if (
              (incoming.length || change.dependencyConsent !== undefined) &&
              !sameConsent(incoming, change.dependencyConsent)
            ) {
              d.exec("ROLLBACK");
              return { applied: false, current };
            }
          }
          await this.remove(
            change.table,
            change.rowId,
            effectiveProjectId,
            change.dependencyConsent,
          );
        } else if (change.action === "create") {
          if (!change.row) throw new Error("Sync create requires a row");
          await this.insert(
            change.table,
            {
              ...cleanRow(change.table, change.row),
              ...(change.table === "tasks" && !("completed_at" in change.row)
                ? { completed_at: null, completed_on: null }
                : {}),
              id: change.rowId,
              created_at: change.row["created_at"],
            },
            userId,
            effectiveProjectId,
            legacyExpense,
          );
        } else {
          if (!change.row) throw new Error("Sync update requires a row");
          await this.update(
            change.table,
            change.rowId,
            {
              ...cleanRow(change.table, change.row),
              ...(change.table === "tasks" && !("completed_at" in change.row)
                ? { completed_at: null, completed_on: null }
                : {}),
            },
            userId,
            effectiveProjectId,
            legacyExpense,
          );
        }
        d.prepare("INSERT INTO app_sync_operations (id, user_id, applied_at) VALUES (?, ?, ?)").run(
          change.id,
          userId,
          new Date().toISOString(),
        );
        d.exec("COMMIT");
        return { applied: true, current: null };
      } catch (error) {
        d.exec("ROLLBACK");
        throw error;
      }
    },
    async deleteSyncOperations(userId) {
      (await db()).prepare("DELETE FROM app_sync_operations WHERE user_id = ?").run(userId);
    },
    async getProjects() {
      return (await db())
        .prepare("SELECT * FROM projects ORDER BY created_at, id")
        .all()
        .map(normalize) as unknown as Project[];
    },
    async getAll(projectId) {
      const d = await db();
      if (projectId && !d.prepare("SELECT id FROM projects WHERE id = ?").get(projectId))
        throw new Error("projects.not_found");
      const out = {} as Record<string, unknown[]>;
      for (const t of TABLE_NAMES) {
        const rows =
          projectId && t !== "projects"
            ? d
                .prepare(`SELECT * FROM ${t} WHERE project_id = ? ORDER BY created_at, id`)
                .all(projectId)
            : d.prepare(`SELECT * FROM ${t} ORDER BY created_at, id`).all();
        out[t] = rows.map(normalize);
      }
      return out as unknown as Workspace;
    },
    async markExpensesSubmitted(projectId, expenses, documents) {
      const d = await db();
      d.exec("BEGIN IMMEDIATE");
      try {
        const documentIds = new Set<string>();
        const expenseIds = new Set<string>();
        for (const expense of expenses) {
          if (typeof expense["id"] !== "string" || expenseIds.has(expense["id"]))
            throw new Error("expenses.export_conflict");
          expenseIds.add(expense["id"]);
          const links = expenseDocuments({
            document_id: typeof expense["document_id"] === "string" ? expense["document_id"] : null,
            document_links:
              typeof expense["document_links"] === "string" ? expense["document_links"] : null,
          });
          if (!links.some((link) => link.role === "invoice"))
            throw new Error("expenses.export_conflict");
          for (const link of links) documentIds.add(link.document_id);
        }
        const suppliedIds = documents.map((document) => document["id"]);
        if (
          new Set(suppliedIds).size !== suppliedIds.length ||
          suppliedIds.length !== documentIds.size ||
          suppliedIds.some((id) => typeof id !== "string" || !documentIds.has(id))
        )
          throw new Error("expenses.export_conflict");
        for (const [table, rows] of [
          ["expenses", expenses],
          ["documents", documents],
        ] as const) {
          for (const expected of rows) {
            const current = d
              .prepare(`SELECT * FROM ${table} WHERE id = ? AND project_id = ?`)
              .get(expected["id"], projectId);
            if (!current || !sameRecord(serializeRow(normalize(current)), expected))
              throw new Error("expenses.export_conflict");
          }
        }
        for (const expense of expenses) {
          if (expense["bank_status"] === "einzureichen")
            d.prepare("UPDATE expenses SET bank_status = ? WHERE id = ? AND project_id = ?").run(
              "eingereicht",
              expense["id"],
              projectId,
            );
        }
        d.exec("COMMIT");
      } catch (error) {
        d.exec("ROLLBACK");
        throw error;
      }
    },
    async getSyncGeneration() {
      const d = await db();
      const existing = d
        .prepare("SELECT value FROM app_settings WHERE key = ?")
        .get(SYNC_GENERATION_SETTING)?.["value"];
      if (typeof existing === "string" && existing) return existing;
      d.prepare("INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)").run(
        SYNC_GENERATION_SETTING,
        crypto.randomUUID(),
      );
      return String(
        d.prepare("SELECT value FROM app_settings WHERE key = ?").get(SYNC_GENERATION_SETTING)?.[
          "value"
        ] ?? "",
      );
    },
    async exportBackup(maxBytes = Number.POSITIVE_INFINITY, includeUploads = true) {
      const d = await db();
      const path = await nodeImport<typeof import("node:path")>("node:" + "path");
      const fs = await nodeImport<typeof import("node:fs/promises")>("node:" + "fs/promises");
      const tables = {} as BackupDatabase["tables"];
      for (const table of TABLE_NAMES)
        tables[table] = d.prepare(`SELECT * FROM ${table} ORDER BY created_at, id`).all();
      const directory = uploadsDir(path);
      const files: BackupFile[] = [];
      let totalBytes = 0;
      const walk = async (relative: string) => {
        for (const entry of await fs.readdir(path.join(directory, relative), {
          withFileTypes: true,
        })) {
          if (!relative && entry.isDirectory() && entry.name.startsWith(".bauplan-restore-"))
            continue;
          const name = relative ? `${relative}/${entry.name}` : entry.name;
          if (entry.isDirectory()) {
            await walk(name);
            continue;
          }
          if (!entry.isFile() || !isSafeStoragePath(name))
            throw new Error("Das Upload-Verzeichnis enthält einen ungültigen Eintrag.");
          const filePath = path.join(directory, ...name.split("/"));
          const fileStat = await fs.stat(filePath);
          totalBytes += fileStat.size;
          if (totalBytes > maxBytes) throw new Error("Die Uploads überschreiten die Backup-Größe.");
          files.push({ name, bytes: new Uint8Array(await fs.readFile(filePath)) });
        }
      };
      if (includeUploads) await walk("");
      return {
        database: {
          tables,
          users: d.prepare("SELECT * FROM app_users ORDER BY id").all(),
          settings: d
            .prepare("SELECT * FROM app_settings WHERE key != ? ORDER BY key")
            .all(SYNC_GENERATION_SETTING),
          appearances: d.prepare(`SELECT * FROM ${USER_APPEARANCE_TABLE} ORDER BY user_id`).all(),
          navigation: d.prepare(`SELECT * FROM ${USER_NAVIGATION_TABLE} ORDER BY user_id`).all(),
          analysisViews: d
            .prepare(`SELECT * FROM ${USER_ANALYSIS_VIEWS_TABLE} ORDER BY user_id`)
            .all(),
          syncOperations: d.prepare("SELECT * FROM app_sync_operations ORDER BY id").all(),
          paperless: {
            config: d.prepare("SELECT * FROM app_paperless_config").all(),
            links: d.prepare("SELECT * FROM app_paperless_links ORDER BY document_id").all(),
            jobs: d
              .prepare("SELECT * FROM app_paperless_jobs ORDER BY id")
              .all()
              .map((job) => ({
                ...job,
                state: ["linked", "failed", "abandoned"].includes(String(job["state"]))
                  ? job["state"]
                  : "paused",
                error: ["linked", "failed", "abandoned"].includes(String(job["state"]))
                  ? job["error"]
                  : "restored",
              })),
          },
        },
        files,
      };
    },
    async restoreBackup(database, files, requireNoUsers = false, preserveUploads = false) {
      validateDependencyGraph(database.tables.tasks, database.tables.events);
      const d = await db();
      const fs = await nodeImport<typeof import("node:fs/promises")>("node:" + "fs/promises");
      const path = await nodeImport<typeof import("node:path")>("node:" + "path");
      const liveDirectory = uploadsDir(path);
      // The uploads directory is often a mount point (Docker volume) that cannot be renamed,
      // so staging happens inside it and only its entries are swapped.
      await fs.mkdir(liveDirectory, { recursive: true });
      const stageDirectory = await fs.mkdtemp(path.join(liveDirectory, ".bauplan-restore-"));
      const stageName = path.basename(stageDirectory);
      const stagedUploads = path.join(stageDirectory, "new");
      const previousUploads = path.join(stageDirectory, "previous");
      const movedOld: string[] = [];
      const movedNew: string[] = [];
      let transactionOpen = false;

      try {
        await fs.mkdir(stagedUploads);
        await fs.mkdir(previousUploads);
        for (const file of files) {
          if (!isSafeStoragePath(file.name) || file.name.startsWith(".bauplan-restore-"))
            throw new Error("Das Backup enthält einen unsicheren Dateipfad.");
          const target = path.join(stagedUploads, ...file.name.split("/"));
          await fs.mkdir(path.dirname(target), { recursive: true });
          await fs.writeFile(target, file.bytes, { flag: "wx" });
        }

        d.exec("BEGIN IMMEDIATE");
        transactionOpen = true;
        if (
          requireNoUsers &&
          Number(d.prepare("SELECT COUNT(*) AS n FROM app_users").get()?.["n"] ?? 0) > 0
        )
          throw new Error("Die Einrichtung wurde bereits abgeschlossen.");

        d.exec(
          "DELETE FROM app_paperless_access; DELETE FROM app_paperless_auto_import; DELETE FROM app_paperless_jobs; DELETE FROM app_paperless_links; DELETE FROM app_paperless_checks; DELETE FROM app_paperless_credentials; DELETE FROM app_paperless_config;",
        );
        for (const table of TABLE_NAMES) d.prepare(`DELETE FROM ${table}`).run();
        d.prepare("DELETE FROM app_users").run();
        d.prepare("DELETE FROM app_settings").run();
        d.prepare(`DELETE FROM ${USER_APPEARANCE_TABLE}`).run();
        d.prepare(`DELETE FROM ${USER_NAVIGATION_TABLE}`).run();
        d.prepare(`DELETE FROM ${USER_ANALYSIS_VIEWS_TABLE}`).run();
        d.prepare("DELETE FROM app_sync_operations").run();
        d.prepare("DELETE FROM app_sessions").run();
        d.exec(
          "DELETE FROM app_push_deliveries; DELETE FROM app_push_jobs; DELETE FROM app_push_subscriptions;",
        );

        const insertRows = (table: string, rows: Record<string, unknown>[]) => {
          for (const row of rows) {
            const keys = Object.keys(row);
            d.prepare(
              `INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`,
            ).run(...keys.map((key) => toSql(row[key])));
          }
        };
        for (const table of TABLE_NAMES) insertRows(table, database.tables[table]);
        insertRows("app_users", database.users);
        insertRows(
          "app_settings",
          database.settings.filter((setting) => setting["key"] !== SYNC_GENERATION_SETTING),
        );
        insertRows("app_settings", [{ key: SYNC_GENERATION_SETTING, value: crypto.randomUUID() }]);
        insertRows(USER_APPEARANCE_TABLE, database.appearances);
        insertRows(USER_NAVIGATION_TABLE, database.navigation);
        insertRows(USER_ANALYSIS_VIEWS_TABLE, database.analysisViews ?? []);
        insertRows("app_sync_operations", database.syncOperations);
        if (database.paperless) {
          insertRows("app_paperless_config", database.paperless.config);
          insertRows("app_paperless_links", database.paperless.links);
          insertRows(
            "app_paperless_jobs",
            database.paperless.jobs.map((job) => ({
              ...job,
              state: ["linked", "failed", "abandoned"].includes(String(job["state"]))
                ? job["state"]
                : "paused",
              error: ["linked", "failed", "abandoned"].includes(String(job["state"]))
                ? job["error"]
                : "restored",
            })),
          );
        }

        // Older backups store files flat and link idea images as documents.
        convertIdeaDocuments(d);

        if (!preserveUploads) {
          for (const name of await fs.readdir(liveDirectory)) {
            if (name === stageName) continue;
            await fs.rename(path.join(liveDirectory, name), path.join(previousUploads, name));
            movedOld.push(name);
          }
          for (const name of await fs.readdir(stagedUploads)) {
            await fs.rename(path.join(stagedUploads, name), path.join(liveDirectory, name));
            movedNew.push(name);
          }
        }
        d.exec("COMMIT");
        transactionOpen = false;
      } catch (error) {
        const recoveryErrors: unknown[] = [];
        if (transactionOpen) {
          try {
            d.exec("ROLLBACK");
          } catch (rollbackError) {
            recoveryErrors.push(rollbackError);
          }
        }
        for (const name of movedNew) {
          try {
            await fs.rm(path.join(liveDirectory, name), { recursive: true, force: true });
          } catch (cleanupError) {
            recoveryErrors.push(cleanupError);
          }
        }
        for (const name of movedOld) {
          try {
            await fs.rename(path.join(previousUploads, name), path.join(liveDirectory, name));
          } catch (restoreError) {
            recoveryErrors.push(restoreError);
          }
        }
        try {
          await fs.rm(stageDirectory, { recursive: true, force: true });
        } catch (cleanupError) {
          recoveryErrors.push(cleanupError);
        }
        if (recoveryErrors.length)
          throw new Error(
            "Der Restore ist fehlgeschlagen und der vorherige Zustand konnte nicht vollständig wiederhergestellt werden.",
            { cause: new AggregateError([error, ...recoveryErrors]) },
          );
        throw error;
      }

      try {
        await fs.rm(stageDirectory, { recursive: true, force: true });
      } catch (error) {
        throw new Error(
          "Backup wurde wiederhergestellt, temporäre Dateien konnten aber nicht vollständig entfernt werden.",
          { cause: error },
        );
      }
      if (!preserveUploads) organizeUploads(d, await uploadsEnv());
    },
    async insert(table, row, actorId, projectId, preserveLegacyExpenseSource) {
      if (table === "invoices") throw new Error("expenses.legacy_invoice_write");
      const d = await db();
      const targetProjectId =
        table === "projects"
          ? undefined
          : (projectId ??
            (typeof row["project_id"] === "string"
              ? row["project_id"]
              : (d.prepare("SELECT id FROM projects ORDER BY created_at, id LIMIT 1").get()?.[
                  "id"
                ] as string | undefined)));
      if (table === "expenses")
        row = expenseTransition(
          row,
          undefined,
          expenseSources(d, targetProjectId),
          preserveLegacyExpenseSource,
        );
      if (projectId) assertProjectReferences(d, table, row, projectId);
      if (table === "tasks") {
        row = taskCompletionPatch(row, undefined, new Date(), true);
        validateTaskDates(row);
        if ("checklist" in row) parseTaskChecklist(row["checklist"]);
      }
      if (table === "projects") assertWeatherLocation(row);
      if (table === "diary_entries") validateDiaryEntry(row);
      if (
        table === "diary_media" &&
        (typeof row["size"] !== "number" ||
          row["size"] <= 0 ||
          row["size"] > MAX_DIARY_MEDIA_BYTES ||
          typeof row["mime_type"] !== "string" ||
          !DIARY_MEDIA_MIME_TYPES.has(row["mime_type"]) ||
          typeof row["storage_path"] !== "string" ||
          !isSafeStoragePath(row["storage_path"]))
      )
        throw new Error("diary.invalid_media");
      if (table === "funding_entries") validateFundingEntry(row, fundingSources(d));
      if (table === "account_transfers") validateAccountTransfer(row, fundingSources(d));
      const id = (row["id"] as string) || crypto.randomUUID();
      const full = {
        ...row,
        ...(table === "projects" ? {} : { project_id: targetProjectId ?? null }),
        id,
        created_at: row["created_at"] ?? new Date().toISOString(),
      };
      const keys = Object.keys(full);
      if (table === "tasks") d.exec("SAVEPOINT task_notification");
      try {
        if (table === "tasks") assertTaskDependencies(d, full);
        d.prepare(
          `INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`,
        ).run(...keys.map((k) => toSql((full as Record<string, unknown>)[k])));
        if (table === "tasks" && actorId) {
          queueAssignment(d, null, full, actorId);
        }
        if (table === "tasks") d.exec("RELEASE task_notification");
        return full;
      } catch (error) {
        if (table === "tasks") d.exec("ROLLBACK TO task_notification; RELEASE task_notification");
        throw error;
      }
    },
    async update(table, id, input, actorId, projectId, preserveLegacyExpenseSource) {
      if (table === "invoices") throw new Error("expenses.legacy_invoice_write");
      // File locations are managed by the server and follow category or collection changes.
      const { storage_path: _storagePath, project_id: requestedProjectId, ...managed } = input;
      if (projectId && requestedProjectId != null && requestedProjectId !== projectId)
        throw new Error("projects.row_not_in_project");
      let patch = managed;
      const d = await db();
      if (table === "expenses") {
        const existing = d.prepare("SELECT * FROM expenses WHERE id = ?").get(id);
        if (!existing) throw new Error("projects.row_not_in_project");
        patch = expenseTransition(
          patch,
          existing,
          expenseSources(d, projectId),
          preserveLegacyExpenseSource,
        );
      }
      if (table !== "projects" && projectId) {
        const existing = d.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
        if (!existing || existing["project_id"] !== projectId)
          throw new Error("projects.row_not_in_project");
        assertProjectReferences(d, table, { ...existing, ...patch }, projectId);
        if (table === "diary_entries") validateDiaryEntry({ ...existing, ...patch });
      }
      if (table === "projects" && Object.keys(patch).some((key) => key.startsWith("weather_"))) {
        const existing = d.prepare("SELECT * FROM projects WHERE id = ?").get(id);
        if (!existing) throw new Error("projects.not_found");
        assertWeatherLocation({ ...existing, ...patch });
      }
      if (table === "tasks") {
        if ("checklist" in patch) parseTaskChecklist(patch["checklist"]);
        const previous = d.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
        if (!previous) throw new Error("projects.row_not_in_project");
        patch = taskCompletionPatch(patch, previous, new Date(), true);
      }
      if (table === "funding_entries") {
        const existing = d.prepare("SELECT * FROM funding_entries WHERE id = ?").get(id);
        if (!existing) throw new Error("funding.not_found");
        validateFundingEntry({ ...existing, ...patch }, fundingSources(d));
      }
      if (table === "account_transfers") {
        const existing = d.prepare("SELECT * FROM account_transfers WHERE id = ?").get(id);
        if (!existing) throw new Error("transfer.not_found");
        validateAccountTransfer({ ...existing, ...patch }, fundingSources(d));
      }
      if (
        table === "budget_pots" &&
        "deducts_from_budget" in patch &&
        !patch["deducts_from_budget"] &&
        d.prepare("SELECT id FROM funding_entries WHERE budget_pot_id = ? LIMIT 1").get(id)
      )
        throw new Error("funding.source_in_use");
      const keys = Object.keys(patch);
      if (!keys.length) return;
      const dependencyMutation = table === "tasks" || (table === "events" && "kind" in patch);
      if (dependencyMutation) d.exec("SAVEPOINT dependency_update");
      try {
        const previous =
          table === "tasks" ? d.prepare("SELECT * FROM tasks WHERE id = ?").get(id) : undefined;
        if (table === "tasks") {
          if (!previous) throw new Error("projects.row_not_in_project");
          validateTaskDates({ ...previous, ...patch });
          if ("dependencies" in patch) assertTaskDependencies(d, { ...previous, ...patch });
        }
        if (
          table === "events" &&
          "kind" in patch &&
          patch["kind"] !== "arbeit" &&
          incomingDependencies(dependencyTasks(d, projectId), { source: "event", id }).length
        )
          throw new Error("dependencies.kind_in_use");
        d.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).run(
          ...keys.map((k) => toSql(patch[k])),
          id,
        );
        if (table === "tasks" && "checklist" in patch && previous) {
          const remaining = new Set(parseTaskChecklist(patch["checklist"]).map((item) => item.id));
          if (parseTaskChecklist(previous["checklist"]).some((item) => !remaining.has(item.id)))
            pruneDiarySubtasks(d, id, remaining, projectId);
        }
        if (table === "tasks" && actorId) {
          if (previous) queueAssignment(d, previous, { ...previous, ...patch }, actorId);
        }
        if (dependencyMutation) d.exec("RELEASE dependency_update");
      } catch (error) {
        if (dependencyMutation) d.exec("ROLLBACK TO dependency_update; RELEASE dependency_update");
        throw error;
      }
      const scope =
        table === "documents" && "category" in patch
          ? { documents: [id] }
          : table === "idea_images" && "idea_id" in patch
            ? { ideaImages: [id] }
            : table === "ideas" && "collection" in patch
              ? { ideas: [id] }
              : null;
      if (scope) organizeUploads(d, await uploadsEnv(), scope);
    },
    async remove(table, id, projectId, dependencyConsent) {
      if (table === "invoices") throw new Error("expenses.legacy_invoice_write");
      const d = await db();
      if (table === "documents") {
        const rows = projectId
          ? d.prepare("SELECT document_links FROM expenses WHERE project_id = ?").all(projectId)
          : d.prepare("SELECT document_links FROM expenses").all();
        if (
          rows.some((row) =>
            expenseDocumentLinks(row["document_links"]).some((link) => link.document_id === id),
          )
        )
          throw new Error("expenses.document_in_use");
      }
      if (table !== "projects" && projectId) {
        const row = d.prepare(`SELECT project_id FROM ${table} WHERE id = ?`).get(id);
        if (!row || row["project_id"] !== projectId) throw new Error("projects.row_not_in_project");
      }
      if (table === "budget_pots") {
        if (d.prepare("SELECT id FROM funding_entries WHERE budget_pot_id = ? LIMIT 1").get(id))
          throw new Error("funding.source_in_use");
        if (
          d
            .prepare(
              "SELECT id FROM account_transfers WHERE from_pot_id = ? OR to_pot_id = ? LIMIT 1",
            )
            .get(id, id)
        )
          throw new Error("transfer.source_in_use");
      }
      d.exec("SAVEPOINT dependency_delete");
      try {
        if (table === "tasks" || table === "events") {
          const source = { source: table === "tasks" ? ("task" as const) : ("event" as const), id };
          const incoming = incomingDependencies(dependencyTasks(d, projectId), source);
          if (incoming.length && dependencyConsent === undefined)
            throw new Error("dependencies.consent");
          if (dependencyConsent !== undefined && !sameConsent(incoming, dependencyConsent))
            throw new Error("dependencies.changed");
          for (const task of incoming)
            d.prepare("UPDATE tasks SET dependencies = ? WHERE id = ?").run(
              withoutDependency(task.dependencies, source),
              task.id,
            );
        }
        const diaryReferenceColumn = Object.entries(DIARY_LINK_TABLES).find(
          ([, relatedTable]) => relatedTable === table,
        )?.[0];
        if (diaryReferenceColumn) {
          const entries = projectId
            ? d
                .prepare(
                  `SELECT id, ${diaryReferenceColumn} FROM diary_entries WHERE project_id = ?`,
                )
                .all(projectId)
            : d.prepare(`SELECT id, ${diaryReferenceColumn} FROM diary_entries`).all();
          for (const entry of entries) {
            const ids = parseDiaryIds(entry[diaryReferenceColumn]);
            if (!ids.includes(id)) continue;
            d.prepare(`UPDATE diary_entries SET ${diaryReferenceColumn} = ? WHERE id = ?`).run(
              JSON.stringify(ids.filter((linkedId) => linkedId !== id)),
              entry["id"],
            );
          }
        }
        if (table === "tasks") pruneDiarySubtasks(d, id, new Set(), projectId);
        if (table === "diary_entries")
          d.prepare("DELETE FROM diary_media WHERE diary_entry_id = ?").run(id);
        d.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
        d.exec("RELEASE dependency_delete");
      } catch (error) {
        d.exec("ROLLBACK TO dependency_delete; RELEASE dependency_delete");
        throw error;
      }
    },
    async attachIdeaPreview(projectId, ideaId, url, image) {
      return attachIdeaPreviewInTransaction(await db(), projectId, ideaId, url, image);
    },
    async putFile(name, _mime, bytes, folder = documentFolder(DEFAULT_DOCUMENT_FOLDER)) {
      await db();
      const env = await uploadsEnv();
      const rel = `${folder}/${crypto.randomUUID()}-${safeName(name)}`;
      const full = resolveUpload(env, rel);
      if (!full) throw new Error("Ungültiger Speicherort.");
      env.fs.mkdirSync(env.path.dirname(full), { recursive: true });
      env.fs.writeFileSync(full, bytes);
      return rel;
    },
    async fileUrl(p) {
      return `/api/files/${encodeURIComponent(p)}`;
    },
    async deleteFile(p) {
      const env = await uploadsEnv();
      const full = resolveUpload(env, p);
      if (!full) return;
      try {
        env.fs.unlinkSync(full);
      } catch (error) {
        if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT"))
          throw error;
      }
      removeEmptyParent(env, full);
    },
    readFile: (p, maxBytes) => readSqliteFile(p, maxBytes),
    async readOcrSettings() {
      const row = (await db())
        .prepare("SELECT value FROM app_settings WHERE key = ?")
        .get("ocr_config");
      return row ? String(row["value"]) : null;
    },
    async writeOcrSettings(value) {
      const d = await db();
      if (value === null) d.prepare("DELETE FROM app_settings WHERE key = ?").run("ocr_config");
      else
        d.prepare(
          "INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        ).run("ocr_config", value);
    },
  };
}

export { paperlessRepo, paperlessRepository } from "./paperless-repo";
export type {
  PaperlessAutoImportRule,
  PaperlessConfig,
  PaperlessJob,
  PaperlessLink,
} from "./paperless-repo";

/* ------------------------------- helpers ------------------------------- */

function fundingSources(db: SqliteDb) {
  return db
    .prepare("SELECT id, name, deducts_from_budget FROM budget_pots")
    .all()
    .map((row) => ({
      id: String(row["id"]),
      name: String(row["name"]),
      deducts_from_budget: Boolean(row["deducts_from_budget"]),
    }));
}

function expenseSources(db: SqliteDb, projectId?: string): BudgetPot[] {
  const rows = projectId
    ? db.prepare("SELECT * FROM budget_pots WHERE project_id = ?").all(projectId)
    : db.prepare("SELECT * FROM budget_pots").all();
  return rows.map((row) => ({
    id: String(row["id"]),
    name: String(row["name"]),
    deducts_from_budget: Boolean(row["deducts_from_budget"]),
    notes: typeof row["notes"] === "string" ? row["notes"] : null,
  }));
}

function normalize(row: Record<string, unknown>) {
  const out: Record<string, unknown> = { ...row };
  delete out["user_id"];
  for (const k of Object.keys(out)) {
    if (NUMERIC_COLS.has(k) && out[k] !== null) out[k] = Number(out[k]);
    if (BOOL_COLS.has(k)) out[k] = Boolean(out[k]);
  }
  return out;
}

function sameRecord(a: Record<string, unknown> | null, b: Record<string, unknown> | null) {
  if (a === null || b === null) return a === b;
  const canonical = (value: Record<string, unknown>) =>
    JSON.stringify(
      Object.fromEntries(
        Object.entries(value).sort(([left], [right]) => left.localeCompare(right)),
      ),
    );
  return canonical(a) === canonical(b);
}

function serializeRow(row: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      value === null ||
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
        ? value
        : String(value),
    ]),
  ) as Record<string, string | number | boolean | null>;
}
