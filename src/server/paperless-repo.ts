import type { PaperlessExportMetadata, PaperlessJobState } from "@/lib/paperless";
import { PaperlessError } from "./paperless-client";
import { getSqliteDb, nodeImport, toSql, uploadsDir, type SqliteDb } from "./sqlite-db";
import { organizeUploads, resolveUpload } from "./uploads";
import { cleanRow } from "@/lib/schema";
import { assertProjectReferences } from "./project-validation";

export type PaperlessConfig = {
  id: number;
  instance_id: string;
  enabled: number;
  api_url: string;
  browser_url: string;
};
export type PaperlessLink = {
  document_id: string;
  instance_id: string;
  remote_id: number;
  direction: "import" | "export";
  linked_at: string;
  checksum: string;
  browser_url: string;
};
export type PaperlessJob = {
  id: string;
  document_id: string;
  instance_id: string;
  user_id: string | null;
  metadata: string;
  state: PaperlessJobState;
  task_id: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
  checksum: string | null;
};
export type PaperlessAutoImportRule = {
  user_id: string;
  instance_id: string;
  tag_id: number;
  revision: string;
  page: number;
  next_run: string;
  lease_until: string | null;
  last_run: string | null;
  imported: number;
  skipped: number;
  failed: number;
  error: string | null;
};
function paperlessAllowed(db: SqliteDb, userId: string) {
  const row = db
    .prepare(
      `SELECT role FROM app_users WHERE id=?
    AND (role='admin' OR (role='member' AND EXISTS(
      SELECT 1 FROM app_paperless_access WHERE user_id=app_users.id)))`,
    )
    .get(userId);
  return Boolean(row);
}
function autoImportCurrent(db: SqliteDb, rule: PaperlessAutoImportRule) {
  return Boolean(
    db
      .prepare(
        `SELECT rule.user_id FROM app_paperless_auto_import rule
    JOIN app_paperless_config config ON config.instance_id=rule.instance_id AND config.enabled=1
    JOIN app_users account ON account.id=rule.user_id AND account.role IN ('admin','member')
    JOIN app_paperless_credentials credential ON credential.user_id=rule.user_id AND credential.instance_id=rule.instance_id
    WHERE rule.user_id=? AND rule.revision=? AND rule.lease_until=?
    AND (account.role='admin' OR EXISTS(SELECT 1 FROM app_paperless_access access WHERE access.user_id=account.id))`,
      )
      .get(rule.user_id, rule.revision, rule.lease_until),
  );
}

/** Private integration storage. No credential or per-user check enters Workspace. */
export function paperlessRepository(database: () => Promise<SqliteDb> = getSqliteDb) {
  return {
    async config() {
      return (await database()).prepare("SELECT * FROM app_paperless_config WHERE id = 1").get() as
        PaperlessConfig | undefined;
    },
    async configure(config: PaperlessConfig) {
      const db = await database();
      db.exec("BEGIN IMMEDIATE");
      try {
        const old = db.prepare("SELECT * FROM app_paperless_config WHERE id = 1").get();
        if (old && old["instance_id"] !== config.instance_id) {
          db.exec(
            "DELETE FROM app_paperless_auto_import; DELETE FROM app_paperless_credentials; DELETE FROM app_paperless_checks;",
          );
        }
        if (!config.enabled || (old && old["instance_id"] !== config.instance_id)) {
          db.prepare(
            "UPDATE app_paperless_jobs SET state = 'paused', error = 'configuration_changed', updated_at = ? WHERE state IN ('queued','processing','transferring')",
          ).run(new Date().toISOString());
        }
        db.prepare(
          `INSERT INTO app_paperless_config (id,instance_id,enabled,api_url,browser_url) VALUES (1,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET instance_id=excluded.instance_id, enabled=excluded.enabled, api_url=excluded.api_url,browser_url=excluded.browser_url`,
        ).run(config.instance_id, config.enabled, config.api_url, config.browser_url);
        db.prepare("UPDATE app_paperless_links SET browser_url=? WHERE instance_id=?").run(
          config.browser_url,
          config.instance_id,
        );
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    async credential(userId: string, instanceId: string) {
      return (await database())
        .prepare(
          "SELECT ciphertext FROM app_paperless_credentials WHERE user_id = ? AND instance_id = ?",
        )
        .get(userId, instanceId)?.["ciphertext"] as string | undefined;
    },
    async connect(userId: string, instanceId: string, ciphertext: string) {
      const db = await database();
      if (!paperlessAllowed(db, userId)) throw new PaperlessError("unauthorized");
      const config = db
        .prepare("SELECT instance_id,enabled FROM app_paperless_config WHERE id = 1")
        .get();
      if (!config || config["instance_id"] !== instanceId || !config["enabled"])
        throw new PaperlessError("configuration_changed");
      db.prepare(
        `INSERT INTO app_paperless_credentials (user_id,instance_id,ciphertext) VALUES (?,?,?)
        ON CONFLICT(user_id) DO UPDATE SET instance_id=excluded.instance_id,ciphertext=excluded.ciphertext`,
      ).run(userId, instanceId, ciphertext);
    },
    async disconnect(userId: string, deleting = false) {
      const db = await database();
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("DELETE FROM app_paperless_credentials WHERE user_id = ?").run(userId);
        db.prepare("DELETE FROM app_paperless_auto_import WHERE user_id = ?").run(userId);
        db.prepare("DELETE FROM app_paperless_checks WHERE user_id = ?").run(userId);
        db.prepare(
          "UPDATE app_paperless_jobs SET state='paused',error=?,updated_at=? WHERE user_id = ? AND state IN ('queued','transferring','processing')",
        ).run(deleting ? "account_deleted" : "disconnected", new Date().toISOString(), userId);
        if (deleting)
          db.prepare("UPDATE app_paperless_jobs SET user_id = NULL WHERE user_id = ?").run(userId);
        if (deleting) db.prepare("DELETE FROM app_paperless_access WHERE user_id=?").run(userId);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    async allowed(userId: string) {
      return paperlessAllowed(await database(), userId);
    },
    async accessList() {
      return (await database())
        .prepare("SELECT user_id FROM app_paperless_access")
        .all()
        .map((row) => String(row["user_id"]));
    },
    async setAccess(actorId: string, userId: string, enabled: boolean) {
      const db = await database();
      db.exec("BEGIN IMMEDIATE");
      try {
        if (db.prepare("SELECT role FROM app_users WHERE id=?").get(actorId)?.["role"] !== "admin")
          throw new PaperlessError("unauthorized");
        const target = db.prepare("SELECT role FROM app_users WHERE id=?").get(userId);
        if (!target) throw new PaperlessError("user_missing");
        if (target["role"] === "admin") throw new PaperlessError("admin_access");
        if (enabled)
          db.prepare("INSERT OR IGNORE INTO app_paperless_access (user_id) VALUES (?)").run(userId);
        else {
          db.prepare("DELETE FROM app_paperless_access WHERE user_id=?").run(userId);
          db.prepare("DELETE FROM app_paperless_auto_import WHERE user_id=?").run(userId);
          db.prepare("DELETE FROM app_paperless_credentials WHERE user_id=?").run(userId);
          db.prepare("DELETE FROM app_paperless_checks WHERE user_id=?").run(userId);
          db.prepare(
            "UPDATE app_paperless_jobs SET state='paused',error='access_revoked',updated_at=? WHERE user_id=? AND state IN ('queued','transferring','processing')",
          ).run(new Date().toISOString(), userId);
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    async autoImport(userId: string) {
      return (await database())
        .prepare("SELECT * FROM app_paperless_auto_import WHERE user_id=?")
        .get(userId) as PaperlessAutoImportRule | undefined;
    },
    async saveAutoImport(userId: string, instanceId: string | null, tagId: number | null) {
      const db = await database();
      if (!paperlessAllowed(db, userId)) throw new PaperlessError("unauthorized");
      if (tagId === null) {
        db.prepare("DELETE FROM app_paperless_auto_import WHERE user_id=?").run(userId);
        return;
      }
      const config = db
        .prepare("SELECT instance_id,enabled FROM app_paperless_config WHERE id=1")
        .get();
      if (!config?.["enabled"] || config["instance_id"] !== instanceId)
        throw new PaperlessError("configuration_changed");
      if (
        !db
          .prepare(
            "SELECT user_id FROM app_paperless_credentials WHERE user_id=? AND instance_id=?",
          )
          .get(userId, instanceId)
      )
        throw new PaperlessError("not_connected");
      db.prepare(
        `INSERT INTO app_paperless_auto_import (user_id,instance_id,tag_id,revision,next_run)
        VALUES (?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET
        instance_id=excluded.instance_id,tag_id=excluded.tag_id,revision=excluded.revision,
        page=1,next_run=excluded.next_run,lease_until=NULL,last_run=NULL,imported=0,skipped=0,failed=0,error=NULL`,
      ).run(userId, instanceId, tagId, crypto.randomUUID(), new Date().toISOString());
    },
    async claimAutoImport() {
      const db = await database();
      const timestamp = new Date().toISOString();
      // One durable lease keeps concurrent server workers from processing the same rule.
      return db
        .prepare(
          `UPDATE app_paperless_auto_import SET lease_until=?
        WHERE user_id=(SELECT rule.user_id FROM app_paperless_auto_import rule
          JOIN app_paperless_config config ON config.instance_id=rule.instance_id AND config.enabled=1
          JOIN app_users account ON account.id=rule.user_id AND account.role IN ('admin','member')
          JOIN app_paperless_credentials credential ON credential.user_id=rule.user_id AND credential.instance_id=rule.instance_id
          WHERE rule.next_run<=? AND (rule.lease_until IS NULL OR rule.lease_until<=?)
          AND (account.role='admin' OR EXISTS(SELECT 1 FROM app_paperless_access access WHERE access.user_id=account.id))
          ORDER BY rule.next_run LIMIT 1) RETURNING *`,
        )
        .get(new Date(Date.now() + 35 * 60_000).toISOString(), timestamp, timestamp) as
        PaperlessAutoImportRule | undefined;
    },
    async autoImportCurrent(rule: PaperlessAutoImportRule) {
      return autoImportCurrent(await database(), rule);
    },
    async finishAutoImport(
      rule: PaperlessAutoImportRule,
      result: {
        page: number;
        imported: number;
        skipped: number;
        failed: number;
        error: string | null;
      },
    ) {
      (await database())
        .prepare(
          `UPDATE app_paperless_auto_import SET page=?,last_run=?,next_run=?,
        lease_until=NULL,imported=?,skipped=?,failed=?,error=? WHERE user_id=? AND revision=? AND lease_until=?`,
        )
        .run(
          result.page,
          new Date().toISOString(),
          new Date(Date.now() + 5 * 60_000).toISOString(),
          result.imported,
          result.skipped,
          result.failed,
          result.error,
          rule.user_id,
          rule.revision,
          rule.lease_until,
        );
    },
    async document(documentId: string) {
      return (await database()).prepare("SELECT * FROM documents WHERE id = ?").get(documentId);
    },
    async link(documentId: string) {
      return (await database())
        .prepare("SELECT * FROM app_paperless_links WHERE document_id = ?")
        .get(documentId) as PaperlessLink | undefined;
    },
    async source(instanceId: string, remoteId: number) {
      return (await database())
        .prepare("SELECT * FROM app_paperless_links WHERE instance_id = ? AND remote_id = ?")
        .get(instanceId, remoteId) as PaperlessLink | undefined;
    },
    async linkDocument(
      link: Omit<PaperlessLink, "browser_url">,
      jobId?: string,
      expectedState?: PaperlessJobState,
    ) {
      const db = await database();
      db.exec("BEGIN IMMEDIATE");
      try {
        if (!db.prepare("SELECT id FROM documents WHERE id = ?").get(link.document_id))
          throw new PaperlessError("document_missing");
        const config = db
          .prepare("SELECT instance_id,browser_url FROM app_paperless_config WHERE id = 1")
          .get();
        if (config?.["instance_id"] !== link.instance_id)
          throw new PaperlessError("configuration_changed");
        if (
          db
            .prepare(
              "SELECT document_id FROM app_paperless_links WHERE document_id = ? OR (instance_id=? AND remote_id=?)",
            )
            .get(link.document_id, link.instance_id, link.remote_id)
        )
          throw new PaperlessError("source_conflict");
        if (jobId) {
          const job = db.prepare("SELECT * FROM app_paperless_jobs WHERE id = ?").get(jobId);
          if (job?.["user_id"] && !paperlessAllowed(db, String(job["user_id"])))
            throw new PaperlessError("unauthorized");
          if (
            !job ||
            !["processing", "unknown", "paused", "failed"].includes(String(job["state"])) ||
            (expectedState && job["state"] !== expectedState)
          )
            throw new PaperlessError("job_changed");
        }
        db.prepare(
          "INSERT INTO app_paperless_links (document_id,instance_id,remote_id,direction,linked_at,checksum,browser_url) VALUES (?,?,?,?,?,?,?)",
        ).run(
          link.document_id,
          link.instance_id,
          link.remote_id,
          link.direction,
          link.linked_at,
          link.checksum,
          config["browser_url"],
        );
        if (jobId)
          db.prepare(
            "UPDATE app_paperless_jobs SET state='linked',error=NULL,updated_at=? WHERE id=?",
          ).run(new Date().toISOString(), jobId);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    async importDocument(
      link: Omit<PaperlessLink, "browser_url">,
      document: Record<string, unknown>,
      actorId: string,
      autoRule?: PaperlessAutoImportRule,
      projectId?: string,
    ) {
      const db = await database();
      const fs = await nodeImport<typeof import("node:fs")>("node:" + "fs");
      const path = await nodeImport<typeof import("node:path")>("node:" + "path");
      const { createHash } = await nodeImport<typeof import("node:crypto")>("node:" + "crypto");
      db.exec("BEGIN IMMEDIATE");
      try {
        if (!paperlessAllowed(db, actorId)) throw new PaperlessError("unauthorized");
        if (autoRule && !autoImportCurrent(db, autoRule))
          throw new PaperlessError("configuration_changed");
        const existing = db
          .prepare(
            "SELECT document_id FROM app_paperless_links WHERE instance_id=? AND remote_id=?",
          )
          .get(link.instance_id, link.remote_id);
        if (existing) {
          db.exec("COMMIT");
          return { documentId: String(existing["document_id"]), duplicate: true };
        }
        const config = db
          .prepare("SELECT instance_id,enabled,browser_url FROM app_paperless_config WHERE id=1")
          .get();
        if (config?.["instance_id"] !== link.instance_id || !config["enabled"])
          throw new PaperlessError("configuration_changed");
        const candidates = db
          .prepare("SELECT id,storage_path FROM documents WHERE size=?")
          .all(document["size"]);
        for (const candidate of candidates) {
          if (typeof candidate["storage_path"] !== "string") continue;
          const file = resolveUpload(
            { fs, path, root: uploadsDir(path) },
            candidate["storage_path"],
          );
          if (!file || !fs.existsSync(file)) {
            console.warn("[paperless] Duplicate check found a missing local file", candidate["id"]);
            continue;
          }
          if (createHash("sha256").update(fs.readFileSync(file)).digest("hex") !== link.checksum)
            continue;
          const documentId = String(candidate["id"]);
          const linked = db
            .prepare("SELECT document_id FROM app_paperless_links WHERE document_id=?")
            .get(documentId);
          const job = db
            .prepare("SELECT state FROM app_paperless_jobs WHERE document_id=?")
            .get(documentId);
          // Keep the existing shared source and unresolved transfer tracking unchanged.
          if (
            !linked &&
            (!job || ["failed", "abandoned", "linked"].includes(String(job["state"])))
          ) {
            db.prepare(
              "INSERT INTO app_paperless_links (document_id,instance_id,remote_id,direction,linked_at,checksum,browser_url) VALUES (?,?,?,?,?,?,?)",
            ).run(
              documentId,
              link.instance_id,
              link.remote_id,
              link.direction,
              link.linked_at,
              link.checksum,
              config["browser_url"],
            );
          }
          db.exec("COMMIT");
          return { documentId, duplicate: true };
        }
        const targetProjectId =
          projectId ??
          (typeof document["project_id"] === "string"
            ? document["project_id"]
            : (db.prepare("SELECT id FROM projects ORDER BY created_at, id LIMIT 1").get()?.[
                "id"
              ] as string | undefined));
        const row = {
          ...cleanRow("documents", {
            ...document,
            project_id: targetProjectId ?? null,
          }),
          id: link.document_id,
          created_at: link.linked_at,
        };
        if (targetProjectId) assertProjectReferences(db, "documents", row, targetProjectId);
        const keys = Object.keys(row);
        db.prepare(
          `INSERT INTO documents (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`,
        ).run(...keys.map((key) => toSql(row[key as keyof typeof row])));
        db.prepare(
          "INSERT INTO app_paperless_links (document_id,instance_id,remote_id,direction,linked_at,checksum,browser_url) VALUES (?,?,?,?,?,?,?)",
        ).run(
          link.document_id,
          link.instance_id,
          link.remote_id,
          link.direction,
          link.linked_at,
          link.checksum,
          config["browser_url"],
        );
        db.exec("COMMIT");
        return { documentId: link.document_id, duplicate: false };
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    async claim(
      documentId: string,
      userId: string,
      instanceId: string,
      metadata: PaperlessExportMetadata,
      retry = false,
    ) {
      const db = await database();
      db.exec("BEGIN IMMEDIATE");
      try {
        if (!paperlessAllowed(db, userId)) throw new PaperlessError("unauthorized");
        if (!db.prepare("SELECT id FROM documents WHERE id = ?").get(documentId))
          throw new PaperlessError("document_missing");
        const config = db
          .prepare("SELECT instance_id,enabled FROM app_paperless_config WHERE id=1")
          .get();
        if (config?.["instance_id"] !== instanceId || !config["enabled"])
          throw new PaperlessError("configuration_changed");
        if (
          db
            .prepare("SELECT document_id FROM app_paperless_links WHERE document_id = ?")
            .get(documentId)
        ) {
          db.exec("COMMIT");
          return false;
        }
        const existing = db
          .prepare("SELECT * FROM app_paperless_jobs WHERE document_id = ?")
          .get(documentId);
        if (
          existing &&
          existing["state"] !== "abandoned" &&
          (!retry ||
            existing["user_id"] !== userId ||
            !["failed", "unknown", "paused", "abandoned"].includes(String(existing["state"])))
        ) {
          db.exec("COMMIT");
          return false;
        }
        const now = new Date().toISOString();
        db.prepare(
          `INSERT INTO app_paperless_jobs (id,document_id,instance_id,user_id,metadata,state,created_at,updated_at) VALUES (?,?,?,?,?,'queued',?,?)
          ON CONFLICT(document_id) DO UPDATE SET id=excluded.id,instance_id=excluded.instance_id,user_id=excluded.user_id,metadata=excluded.metadata,state='queued',task_id=NULL,error=NULL,created_at=excluded.created_at,updated_at=excluded.updated_at,checksum=NULL`,
        ).run(
          crypto.randomUUID(),
          documentId,
          instanceId,
          userId,
          JSON.stringify(metadata),
          now,
          now,
        );
        db.exec("COMMIT");
        return true;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    async job(documentId: string) {
      return (await database())
        .prepare("SELECT * FROM app_paperless_jobs WHERE document_id = ?")
        .get(documentId) as PaperlessJob | undefined;
    },
    async jobs() {
      return (await database())
        .prepare(
          "SELECT * FROM app_paperless_jobs WHERE state IN ('queued','processing') ORDER BY created_at LIMIT 50",
        )
        .all() as PaperlessJob[];
    },
    async transition(
      id: string,
      from: PaperlessJobState,
      state: PaperlessJobState,
      patch: { taskId?: string; error?: string | null; checksum?: string } = {},
    ) {
      const db = await database();
      const result = db
        .prepare(
          `UPDATE app_paperless_jobs SET state=?,updated_at=?,error=?,task_id=COALESCE(?,task_id),checksum=COALESCE(?,checksum) WHERE id=? AND state=?`,
        )
        .run(
          state,
          new Date().toISOString(),
          patch.error ?? null,
          patch.taskId ?? null,
          patch.checksum ?? null,
          id,
          from,
        ) as { changes: number };
      return result.changes === 1;
    },
    async recover() {
      (await database())
        .prepare(
          "UPDATE app_paperless_jobs SET state='unknown',error='submission_unknown',updated_at=? WHERE state='transferring'",
        )
        .run(new Date().toISOString());
    },
    async accepted(id: string, taskId: string) {
      // A disconnect/configuration edit during submission must not discard the accepted task ID.
      (await database())
        .prepare(
          `UPDATE app_paperless_jobs SET task_id=?,updated_at=?,
        state=CASE WHEN state='transferring' THEN 'processing' ELSE state END
        WHERE id=? AND state IN ('transferring','paused','unknown')`,
        )
        .run(taskId, new Date().toISOString(), id);
    },
    async check(
      userId: string,
      documentId: string,
      state: "verified" | "inaccessible" | "unknown",
    ) {
      const now = new Date().toISOString();
      const db = await database();
      if (!paperlessAllowed(db, userId)) throw new PaperlessError("unauthorized");
      db.prepare(
        `INSERT INTO app_paperless_checks (user_id,document_id,state,checked_at,last_verified_at) VALUES (?,?,?,?,?)
        ON CONFLICT(user_id,document_id) DO UPDATE SET state=excluded.state,checked_at=excluded.checked_at,last_verified_at=COALESCE(excluded.last_verified_at,app_paperless_checks.last_verified_at)`,
      ).run(userId, documentId, state, now, state === "verified" ? now : null);
    },
    async states(userId: string) {
      const db = await database();
      return {
        role: db.prepare("SELECT role FROM app_users WHERE id = ?").get(userId)?.["role"],
        documents: db.prepare("SELECT id FROM documents").all(),
        links: db.prepare("SELECT * FROM app_paperless_links").all() as PaperlessLink[],
        jobs: db.prepare("SELECT * FROM app_paperless_jobs").all() as PaperlessJob[],
        checks: db.prepare("SELECT * FROM app_paperless_checks WHERE user_id = ?").all(userId),
      };
    },
  };
}
export const paperlessRepo = paperlessRepository();
