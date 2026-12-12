import { openDB, type IDBPDatabase } from "idb";
import type { TableName, Workspace } from "./schema";
import { withoutDependency, type DependencyConsent } from "./task-dependencies";
import { DIARY_LINK_TABLES, parseDiaryIds, withoutDiarySubtasks } from "./diary";
import { parseTaskChecklist } from "./tasks";

const DB_NAME = "bauplan-offline";
const DB_VERSION = 2;
const ACCOUNT_KEY = "bauplan.offline.account";
const LOGOUT_KEY = "bauplan.offline.logout";
export const OFFLINE_QUEUE_CHANGE_EVENT = "bauplan:offline-queue-change";

export type OfflineChange = {
  id: string;
  userId: string;
  sequence: number;
  table: TableName;
  action: "create" | "update" | "delete";
  rowId: string;
  base: Record<string, unknown> | null;
  row: Record<string, unknown> | null;
  projectId?: string | null;
  syncGeneration?: string | undefined;
  conflict?: Record<string, unknown> | null;
  dependencyConsent?: DependencyConsent | undefined;
};

export type PendingUpload = {
  id: string;
  userId: string;
  file: Blob;
  name: string;
  mime: string;
  meta: Record<string, unknown>;
  projectId?: string;
  syncGeneration?: string | undefined;
};

type OfflineDb = {
  snapshots: { key: string; value: Workspace };
  changes: OfflineChange;
  uploads: PendingUpload;
};

let dbPromise: Promise<IDBPDatabase<OfflineDb>> | undefined;

function database() {
  if (!dbPromise) {
    dbPromise = openDB<OfflineDb>(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion, _newVersion, transaction) {
        if (!db.objectStoreNames.contains("snapshots")) db.createObjectStore("snapshots");
        const changes = db.objectStoreNames.contains("changes")
          ? transaction.objectStore("changes")
          : db.createObjectStore("changes", { keyPath: "id" });
        if (!changes.indexNames.contains("userId")) changes.createIndex("userId", "userId");
        const uploads = db.objectStoreNames.contains("uploads")
          ? transaction.objectStore("uploads")
          : db.createObjectStore("uploads", { keyPath: "id" });
        if (!uploads.indexNames.contains("userId")) uploads.createIndex("userId", "userId");
        if (!db.objectStoreNames.contains("metadata")) db.createObjectStore("metadata");
        if (oldVersion < 2) {
          const sequenceByUser = new Map<string, number>();
          void changes.getAll().then((previousChanges) => {
            for (const change of previousChanges) {
              const nextSequence = (sequenceByUser.get(change.userId) ?? 0) + 1;
              const sequence =
                typeof change.sequence === "number"
                  ? Math.max(nextSequence, change.sequence)
                  : nextSequence;
              sequenceByUser.set(change.userId, sequence);
              if (typeof change.sequence !== "number") changes.put({ ...change, sequence });
            }
            for (const [userId, sequence] of sequenceByUser)
              transaction.objectStore("metadata").put(sequence, userId);
          });
        }
      },
    });
  }
  return dbPromise;
}

export type OfflineAccount = {
  id: string;
  email: string;
  name: string | null;
  role: "admin" | "member";
  syncGeneration?: string | undefined;
};

export function setOfflineAccount(account: OfflineAccount) {
  localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account));
}

export function getOfflineAccount(): OfflineAccount | null {
  if (typeof localStorage === "undefined") return null;
  const value = localStorage.getItem(ACCOUNT_KEY);
  if (!value) return null;
  try {
    const account = JSON.parse(value) as OfflineAccount;
    if (
      typeof account.id !== "string" ||
      typeof account.email !== "string" ||
      (account.name !== null && typeof account.name !== "string") ||
      !["admin", "member"].includes(account.role)
    )
      return null;
    return account;
  } catch {
    return null;
  }
}

export function clearOfflineAccount() {
  localStorage.removeItem(ACCOUNT_KEY);
}

export function signalOfflineQueueChange() {
  window.dispatchEvent(new Event(OFFLINE_QUEUE_CHANGE_EVENT));
}

export function requestOfflineLogout() {
  localStorage.setItem(LOGOUT_KEY, "1");
}

export function hasPendingOfflineLogout() {
  return localStorage.getItem(LOGOUT_KEY) === "1";
}

export function clearPendingOfflineLogout() {
  localStorage.removeItem(LOGOUT_KEY);
}

export async function saveSnapshot(userId: string, workspace: Workspace, projectId?: string) {
  await (
    await database()
  ).put(
    "snapshots",
    structuredClone(workspace),
    projectId ? snapshotKey(userId, projectId) : userId,
  );
}

export async function loadSnapshot(userId: string, projectId?: string) {
  const db = await database();
  const projectSnapshot = projectId
    ? await db.get("snapshots", snapshotKey(userId, projectId))
    : undefined;
  const legacySnapshot = projectSnapshot ? undefined : await db.get("snapshots", userId);
  if (
    projectId &&
    legacySnapshot &&
    (legacySnapshot.projects.length !== 1 ||
      legacySnapshot.projects[0]?.id !== projectId ||
      Object.entries(legacySnapshot).some(
        ([table, rows]) =>
          table !== "projects" &&
          Array.isArray(rows) &&
          rows.some((row) => row["project_id"] != null),
      ))
  )
    return undefined;
  const snapshot = projectSnapshot ?? legacySnapshot;
  if (!snapshot) return undefined;
  const workspace = {
    ...snapshot,
    funding_entries: snapshot.funding_entries ?? [],
    account_transfers: snapshot.account_transfers ?? [],
    diary_entries: snapshot.diary_entries ?? [],
    diary_media: snapshot.diary_media ?? [],
  };
  if (projectId) {
    const records = workspace as unknown as Record<string, Record<string, unknown>[]>;
    for (const table of Object.keys(workspace) as (keyof Workspace)[]) {
      if (table === "projects") continue;
      records[table] = (records[table] ?? []).map((row) =>
        row["project_id"] == null ? { ...row, project_id: projectId } : row,
      );
    }
  }
  return workspace;
}

export async function loadProjectListSnapshot(userId: string) {
  const db = await database();
  const keys = await db.getAllKeys("snapshots");
  const matchingKeys = keys.filter(
    (key) => key === userId || (typeof key === "string" && key.startsWith(`${userId}::`)),
  );
  for (const key of matchingKeys) {
    const snapshot = await db.get("snapshots", key);
    if (snapshot?.projects) return snapshot.projects;
  }
  return undefined;
}

export async function saveChange(change: OfflineChange) {
  await (await database()).put("changes", change);
}

export async function persistChange(
  userId: string,
  workspace: Workspace,
  change: OfflineChange,
  projectId?: string,
) {
  const db = await database();
  const tx = db.transaction(["snapshots", "changes", "metadata"], "readwrite");
  const sequence = Number((await tx.objectStore("metadata").get(userId)) ?? 0) + 1;
  await Promise.all([
    tx
      .objectStore("snapshots")
      .put(structuredClone(workspace), projectId ? snapshotKey(userId, projectId) : userId),
    tx.objectStore("changes").put({ ...change, sequence }),
    tx.objectStore("metadata").put(sequence, userId),
  ]);
  await tx.done;
}

export async function persistUpload(userId: string, workspace: Workspace, upload: PendingUpload) {
  const db = await database();
  const tx = db.transaction(["snapshots", "uploads"], "readwrite");
  await Promise.all([
    tx
      .objectStore("snapshots")
      .put(
        structuredClone(workspace),
        upload.projectId ? snapshotKey(userId, upload.projectId) : userId,
      ),
    tx.objectStore("uploads").put(upload),
  ]);
  await tx.done;
}

export async function listChanges(userId: string) {
  return (await database())
    .getAllFromIndex("changes", "userId", userId)
    .then((changes) => changes.sort((left, right) => left.sequence - right.sequence));
}

export async function removeChange(id: string) {
  await (await database()).delete("changes", id);
}

export async function saveUpload(upload: PendingUpload) {
  await (await database()).put("uploads", upload);
}

export async function listUploads(userId: string) {
  return (await database()).getAllFromIndex("uploads", "userId", userId);
}

export async function removeUpload(id: string) {
  await (await database()).delete("uploads", id);
}

export async function clearAccountData(userId: string) {
  const db = await database();
  const tx = db.transaction(["snapshots", "changes", "uploads", "metadata"], "readwrite");
  await Promise.all([
    tx.objectStore("metadata").delete(userId),
    tx
      .objectStore("snapshots")
      .openCursor()
      .then(async (cursor) => {
        while (cursor) {
          if (cursor.key === userId || String(cursor.key).startsWith(`${userId}::`))
            await cursor.delete();
          cursor = await cursor.continue();
        }
      }),
    tx
      .objectStore("changes")
      .index("userId")
      .openCursor(IDBKeyRange.only(userId))
      .then(async (cursor) => {
        while (cursor) {
          await cursor.delete();
          cursor = await cursor.continue();
        }
      }),
    tx
      .objectStore("uploads")
      .index("userId")
      .openCursor(IDBKeyRange.only(userId))
      .then(async (cursor) => {
        while (cursor) {
          await cursor.delete();
          cursor = await cursor.continue();
        }
      }),
  ]);
  await tx.done;
}

function snapshotKey(userId: string, projectId: string) {
  return `${userId}::${projectId}`;
}

export function applyChange(workspace: Workspace, change: OfflineChange): Workspace {
  const copy = structuredClone(workspace);
  // Snapshots saved by older versions may lack newer tables.
  const rows = ((copy as unknown as Record<string, unknown[]>)[change.table] ??= []) as Record<
    string,
    unknown
  >[];
  const index = rows.findIndex((item) => item["id"] === change.rowId);
  if (change.action === "delete") {
    if (index !== -1) rows.splice(index, 1);
    const diaryColumn = Object.entries(DIARY_LINK_TABLES).find(
      ([, table]) => table === change.table,
    )?.[0];
    if (diaryColumn)
      copy.diary_entries = (copy.diary_entries ?? []).map((entry) => {
        const ids = parseDiaryIds(entry[diaryColumn as keyof typeof DIARY_LINK_TABLES]);
        return ids.includes(change.rowId)
          ? { ...entry, [diaryColumn]: JSON.stringify(ids.filter((id) => id !== change.rowId)) }
          : entry;
      });
    if (change.table === "tasks" || change.table === "events") {
      const source = {
        source: change.table === "tasks" ? ("task" as const) : ("event" as const),
        id: change.rowId,
      };
      copy.tasks = copy.tasks.map((task) => ({
        ...task,
        ...(task.dependencies
          ? { dependencies: withoutDependency(task.dependencies, source) }
          : {}),
      }));
    }
  } else if (index === -1 && change.row) {
    rows.push(change.row);
  } else if (index !== -1 && change.row) {
    rows[index] = change.row;
  }
  if (
    change.table === "tasks" &&
    (change.action === "delete" || (change.row && "checklist" in change.row))
  ) {
    const remaining = new Set(
      change.action === "delete"
        ? []
        : parseTaskChecklist(change.row?.["checklist"]).map((item) => item.id),
    );
    copy.diary_entries = (copy.diary_entries ?? []).map((entry) =>
      withoutDiarySubtasks(entry, change.rowId, remaining),
    );
  }
  return copy;
}
