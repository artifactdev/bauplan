// Uses Node's built-in node:sqlite (Node >= 22.5). Computed dynamic imports
// keep Node-only modules out of browser-side module graphs.

import { migrateDatabase } from "./migrations";
import { organizeUploads, type UploadsEnv } from "./uploads";

export type SqliteDb = {
  exec(sql: string): void;
  prepare(sql: string): {
    all(...p: unknown[]): Record<string, unknown>[];
    run(...p: unknown[]): unknown;
    get(...p: unknown[]): Record<string, unknown> | undefined;
  };
};

export function toSql(value: unknown) {
  if (typeof value === "boolean") return value ? 1 : 0;
  return value ?? null;
}

let dbPromise: Promise<SqliteDb> | null = null;

export async function nodeImport<T>(name: string): Promise<T> {
  return (await import(/* @vite-ignore */ name)) as T;
}

function dataDir() {
  return process.env["DATA_DIR"] || "./data";
}

export function uploadsDir(path: typeof import("node:path")) {
  return process.env["UPLOADS_DIR"] || path.join(dataDir(), "uploads");
}

export async function uploadsEnv(): Promise<UploadsEnv> {
  const fs = await nodeImport<typeof import("node:fs")>("node:" + "fs");
  const path = await nodeImport<typeof import("node:path")>("node:" + "path");
  return { fs, path, root: uploadsDir(path) };
}

async function openDb(): Promise<SqliteDb> {
  const fs = await nodeImport<typeof import("node:fs")>("node:" + "fs");
  const path = await nodeImport<typeof import("node:path")>("node:" + "path");
  const { DatabaseSync } = await nodeImport<{
    DatabaseSync: new (f: string) => SqliteDb & { close(): void };
  }>("node:" + "sqlite");
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.mkdirSync(uploadsDir(path), { recursive: true });
  const db = new DatabaseSync(path.join(dataDir(), "renovierung.db"));
  try {
    migrateDatabase(db);
  } catch (error) {
    db.close();
    throw error;
  }
  try {
    organizeUploads(db, await uploadsEnv());
  } catch (error) {
    console.warn("[uploads] Could not organize upload folders", error);
  }
  return db;
}

/** Shared SQLite handle (also used by the self-hosted login in local-auth.ts). */
export function getSqliteDb(): Promise<SqliteDb> {
  return (dbPromise ??= openDb());
}
