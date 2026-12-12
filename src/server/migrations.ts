import {
  BOOL_COLS,
  NUMERIC_COLS,
  TABLE_NAMES,
  TABLES,
  SYNC_OPERATIONS_DDL,
  USER_APPEARANCE_DDL,
  USER_NAVIGATION_DDL,
  USER_ANALYSIS_VIEWS_DDL,
  PUSH_DDL,
  PAPERLESS_DDL,
  PAPERLESS_AUTO_IMPORT_DDL,
  PAPERLESS_ACCESS_DDL,
  PAPERLESS_FILE_GUARD_DDL,
  DEFAULT_COST_ITEM_TITLES,
} from "@/lib/schema";
import type { SqliteDb } from "./repo";
import { legacyInvoiceExpense, migrateExpenseStatus } from "@/lib/expenses";
import { convertIdeaDocuments } from "./uploads";

type Migration = { version: number; name: string; up: (db: SqliteDb) => void };

const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: "local-accounts-and-private-settings",
    up(db) {
      db.exec(
        "CREATE TABLE IF NOT EXISTS app_users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT, password_hash TEXT, role TEXT NOT NULL, oidc_sub TEXT UNIQUE, created_at TEXT NOT NULL)",
      );
      db.exec(
        "CREATE TABLE IF NOT EXISTS app_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL)",
      );
      db.exec("CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT)");
      db.exec(USER_APPEARANCE_DDL);
      db.exec(USER_NAVIGATION_DDL);
      db.exec(SYNC_OPERATIONS_DDL);
    },
  },
  {
    version: 2,
    name: "unify-invoices-and-expenses",
    up(db) {
      for (const invoice of db.prepare("SELECT * FROM invoices").all()) {
        const expense = legacyInvoiceExpense(invoice);
        const keys = Object.keys(expense);
        db.prepare(
          `INSERT INTO expenses (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`,
        ).run(...keys.map((key) => toSqlValue(expense[key])));
      }
      db.exec("DELETE FROM invoices");
    },
  },
  {
    version: 3,
    name: "additional-funding-ledger",
    // The shared schema creates the ledger; versioning prevents older builds from ignoring it.
    up() {},
  },
  {
    version: 4,
    name: "web-push-notifications",
    up(db) {
      db.exec(PUSH_DDL);
    },
  },
  {
    version: 5,
    name: "paperless-private-connector",
    up(db) {
      db.exec(PAPERLESS_DDL);
    },
  },
  {
    version: 6,
    name: "paperless-link-browser-url",
    up(db) {
      const columns = db.prepare("PRAGMA table_info(app_paperless_links)").all();
      if (columns.some((column) => column["name"] === "browser_url")) return;
      if (
        db
          .prepare(
            `
          SELECT document_id FROM app_paperless_links AS link
          WHERE NOT EXISTS (
            SELECT 1 FROM app_paperless_config AS config
            WHERE config.instance_id = link.instance_id AND length(trim(config.browser_url)) > 0
          ) LIMIT 1
        `,
          )
          .get()
      )
        throw new Error("Cannot recover the browser URL for a legacy Paperless link.");
      db.exec(`
        ALTER TABLE app_paperless_links ADD COLUMN browser_url TEXT NOT NULL DEFAULT '';
        UPDATE app_paperless_links SET browser_url = (
          SELECT browser_url FROM app_paperless_config
          WHERE app_paperless_config.instance_id = app_paperless_links.instance_id
        );
      `);
    },
  },
  {
    version: 7,
    name: "paperless-tag-auto-import",
    up(db) {
      db.exec(PAPERLESS_AUTO_IMPORT_DDL);
    },
  },
  {
    version: 8,
    name: "paperless-per-user-access",
    up(db) {
      db.exec(PAPERLESS_ACCESS_DDL);
    },
  },
  {
    version: 9,
    name: "idea-images",
    up(db) {
      // Linked Paperless documents may now move between folders (same file, same bytes).
      db.exec("DROP TRIGGER IF EXISTS paperless_document_file_guard");
      db.exec(PAPERLESS_FILE_GUARD_DDL);
      convertIdeaDocuments(db);
      const columns = db.prepare("PRAGMA table_info(documents)").all();
      // Pre-release builds linked idea images through this column.
      if (columns.some((column) => column["name"] === "idea_id"))
        db.exec("ALTER TABLE documents DROP COLUMN idea_id");
    },
  },
  {
    version: 10,
    name: "default-acquisition-and-demolition-cost-items",
    up(db) {
      for (const title of DEFAULT_COST_ITEM_TITLES) {
        const existing = db
          .prepare("SELECT id FROM cost_items WHERE lower(trim(title)) = lower(?) LIMIT 1")
          .get(title);
        if (existing) continue;
        db.prepare(
          "INSERT INTO cost_items (id, created_at, trade_id, title, description, planned) VALUES (?, ?, NULL, ?, NULL, 0)",
        ).run(crypto.randomUUID(), new Date().toISOString(), title);
      }
    },
  },
  {
    version: 11,
    name: "analysis-saved-views",
    up(db) {
      db.exec(USER_ANALYSIS_VIEWS_DDL);
    },
  },
  {
    version: 12,
    name: "multiple-project-workspaces",
    up(db) {
      const projectId = db
        .prepare("SELECT id FROM projects ORDER BY created_at, id LIMIT 1")
        .get()?.["id"];
      const tables = TABLE_NAMES.filter((table) => table !== "projects");
      for (const table of TABLE_NAMES) {
        if (table === "projects") continue;
        if (typeof projectId === "string")
          db.prepare(`UPDATE ${table} SET project_id = ? WHERE project_id IS NULL`).run(projectId);
        db.exec(`CREATE INDEX IF NOT EXISTS ${table}_project_id ON ${table}(project_id)`);
      }
      db.exec(`
        CREATE TRIGGER IF NOT EXISTS first_project_assigns_workspace
        AFTER INSERT ON projects
        WHEN (SELECT COUNT(*) FROM projects) = 1
        BEGIN
          ${tables.map((table) => `UPDATE ${table} SET project_id = NEW.id WHERE project_id IS NULL;`).join("\n")}
        END;
      `);
    },
  },
  {
    version: 13,
    name: "project-link-preview-preference",
    up(db) {
      db.exec("UPDATE projects SET link_previews_enabled = 0 WHERE link_previews_enabled IS NULL");
    },
  },
  {
    version: 14,
    name: "stored-idea-link-previews",
    up(db) {
      db.exec("UPDATE idea_images SET source = 'upload' WHERE source IS NULL");
    },
  },
  {
    version: 15,
    name: "separate-expense-bank-status",
    up(db) {
      for (const row of db.prepare("SELECT id, status FROM expenses").all()) {
        const status = row["status"];
        if (status == null) {
          db.prepare("UPDATE expenses SET status = 'bezahlt', bank_status = ? WHERE id = ?").run(
            "einzureichen",
            row["id"],
          );
          continue;
        }
        if (
          status !== "offen" &&
          status !== "bezahlt" &&
          status !== "eingereicht" &&
          status !== "erstattet" &&
          status !== "abgelehnt"
        )
          throw new Error("Cannot migrate an expense with an invalid status.");
        const migrated = migrateExpenseStatus(status);
        db.prepare("UPDATE expenses SET status = ?, bank_status = ? WHERE id = ?").run(
          migrated.status,
          migrated.bank_status,
          row["id"],
        );
      }
    },
  },
  {
    version: 16,
    name: "construction-diary",
    up(db) {
      db.exec(`
        CREATE INDEX IF NOT EXISTS diary_entries_project_date
          ON diary_entries(project_id, entry_date, created_at);
        CREATE INDEX IF NOT EXISTS diary_media_entry
          ON diary_media(project_id, diary_entry_id);
      `);
    },
  },
  {
    version: 17,
    name: "task-completion-day",
    up() {},
  },
  {
    version: 18,
    name: "diary-financial-links",
    up() {},
  },
  {
    // Released with 2.2.0. The diary subtask links were removed again, but installations that
    // already applied this version must keep starting; never renumber or delete a released
    // migration.
    version: 19,
    name: "diary-subtask-links",
    up() {},
  },
  {
    // The shared schema creates the transfer ledger; versioning prevents older builds from
    // ignoring it and from moving budget money without the matching interest drawdown.
    version: 20,
    name: "account-transfers",
    up() {},
  },
];

function toSqlValue(value: unknown): string | number | null {
  if (typeof value === "string" || typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value == null) return null;
  throw new Error("Unsupported invoice migration value.");
}

function synchronizeWorkspaceSchema(db: SqliteDb) {
  const columnDefinition = (table: string, column: string) =>
    table === "projects" && column === "link_previews_enabled"
      ? "INTEGER NOT NULL DEFAULT 0"
      : table === "idea_images" && column === "source"
        ? "TEXT NOT NULL DEFAULT 'upload'"
        : NUMERIC_COLS.has(column)
          ? "REAL"
          : BOOL_COLS.has(column)
            ? "INTEGER"
            : "TEXT";
  for (const table of TABLE_NAMES) {
    const columns = TABLES[table] as readonly string[];
    db.exec(
      `CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, ${columns.map((column) => `${column} ${columnDefinition(table, column)}`).join(", ")})`,
    );
    const existing = new Set(
      db
        .prepare(`PRAGMA table_info(${table})`)
        .all()
        .map((row) => String(row["name"])),
    );
    for (const column of columns) {
      if (!existing.has(column))
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${columnDefinition(table, column)}`);
    }
  }
}

/** Additive schema changes and ordered data migrations commit together, before any reads. */
export function migrateDatabase(db: SqliteDb, migrations: readonly Migration[] = MIGRATIONS) {
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec("BEGIN IMMEDIATE");
  try {
    const version = Number(db.prepare("PRAGMA user_version").get()?.["user_version"] ?? 0);
    const latest = migrations.at(-1)?.version ?? 0;
    if (version > latest)
      throw new Error(`Database version ${version} is newer than supported version ${latest}.`);
    let previous = 0;
    for (const migration of migrations) {
      if (!Number.isInteger(migration.version) || migration.version !== previous + 1)
        throw new Error("Database migrations must have consecutive versions starting at 1.");
      previous = migration.version;
    }

    synchronizeWorkspaceSchema(db);
    for (const migration of migrations) {
      if (migration.version <= version) continue;
      console.info(`[database] Migrating to v${migration.version}: ${migration.name}`);
      migration.up(db);
      db.exec(`PRAGMA user_version = ${migration.version}`);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw new Error("Database migration failed; no changes were committed.", { cause: error });
  }
}
