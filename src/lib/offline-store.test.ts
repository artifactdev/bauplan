import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import {
  applyChange,
  clearAccountData,
  clearOfflineAccount,
  getOfflineAccount,
  listChanges,
  listUploads,
  loadSnapshot,
  persistChange,
  persistUpload,
  saveSnapshot,
  setOfflineAccount,
  type OfflineChange,
} from "./offline-store";
import type { Workspace } from "./schema";

const emptyWorkspace: Workspace = {
  projects: [],
  trades: [],
  cost_items: [],
  offers: [],
  invoices: [],
  documents: [],
  tasks: [],
  events: [],
  ideas: [],
  idea_images: [],
  contacts: [],
  expenses: [],
  budget_pots: [],
  funding_entries: [],
  account_transfers: [],
  credit_terms: [],
  credit_repayments: [],
  diary_entries: [],
  diary_media: [],
};

describe("account-scoped offline storage", () => {
  it("cleans independently linked subtasks after checklist edits and task deletion offline", () => {
    const task = {
      id: "parent",
      title: "Installation",
      status: "offen" as const,
      priority: "mittel" as const,
      assignee_id: null,
      trade_id: null,
      phase: null,
      due_date: null,
      notes: null,
      cost_item_id: null,
      document_id: null,
      checklist: JSON.stringify([
        { id: "remove", title: "Remove", done: true },
        { id: "keep", title: "Keep", done: false },
      ]),
    };
    const snapshot: Workspace = {
      ...emptyWorkspace,
      tasks: [task],
      diary_entries: [
        {
          id: "report",
          title: "Work",
          entry_date: "2026-11-17",
          work_done: null,
          progress: null,
          issues: null,
          weather_snapshot: null,
          task_ids: null,
          event_ids: null,
          trade_ids: null,
          subtask_links: JSON.stringify([
            { task_id: "parent", subtask_id: "remove" },
            { task_id: "parent", subtask_id: "keep" },
          ]),
        },
      ],
    };
    const edit: OfflineChange = {
      id: "edit",
      userId: "account",
      sequence: 0,
      table: "tasks",
      action: "update",
      rowId: "parent",
      base: task,
      row: { ...task, checklist: JSON.stringify([{ id: "keep", title: "Keep", done: false }]) },
    };
    const next = applyChange(snapshot, edit);
    expect(JSON.parse(next.diary_entries[0]!.subtask_links!)).toEqual([
      { task_id: "parent", subtask_id: "keep" },
    ]);
    expect(JSON.parse(snapshot.diary_entries[0]!.subtask_links!)).toHaveLength(2);
    expect(
      applyChange(next, {
        ...edit,
        id: "delete",
        action: "delete",
        row: null,
      }).diary_entries[0]!.subtask_links,
    ).toBe("[]");
  });
  it("cleans financial diary links offline without removing same-ID links from other categories", () => {
    const snapshot: Workspace = {
      ...emptyWorkspace,
      diary_entries: [
        {
          id: "entry",
          title: "Work report",
          entry_date: "2026-06-17",
          work_done: null,
          progress: null,
          issues: null,
          weather_snapshot: null,
          task_ids: null,
          event_ids: null,
          trade_ids: null,
          offer_ids: '["same","keep"]',
          payment_ids: '["same"]',
        },
      ],
    };
    const untouched = {
      ...snapshot.diary_entries[0]!,
      id: "untouched",
      offer_ids: null,
      payment_ids: null,
    };
    snapshot.diary_entries.push(untouched);
    const deletion: OfflineChange = {
      id: "delete-offer",
      userId: "account",
      sequence: 0,
      table: "offers",
      action: "delete",
      rowId: "same",
      base: null,
      row: null,
    };
    const next = applyChange(snapshot, deletion);
    expect(next.diary_entries[0]).toMatchObject({ offer_ids: '["keep"]', payment_ids: '["same"]' });
    expect(snapshot.diary_entries[0]?.offer_ids).toBe('["same","keep"]');
    expect(next.diary_entries[1]).toEqual(untouched);
    expect(
      applyChange(next, { ...deletion, table: "expenses" }).diary_entries[0]?.payment_ids,
    ).toBe("[]");
  });
  it("removes only matching work prerequisites from the snapshot without mutating the original", () => {
    const dependencies = JSON.stringify([
      { source: "event", id: "work", lag_days: 2 },
      { source: "task", id: "work", lag_days: 0 },
    ]);
    const task = {
      id: "successor",
      title: "Close walls",
      status: "offen" as const,
      priority: "mittel" as const,
      assignee_id: null,
      trade_id: null,
      phase: null,
      due_date: null,
      cost_item_id: null,
      document_id: null,
      notes: null,
      dependencies,
    };
    const deletion: OfflineChange = {
      id: "delete-work",
      userId: "dependency-account",
      sequence: 0,
      table: "events",
      action: "delete",
      rowId: "work",
      base: null,
      row: null,
      dependencyConsent: [{ id: task.id, dependencies }],
    };
    const snapshot = { ...emptyWorkspace, tasks: [task] };
    const next = applyChange(snapshot, deletion);
    expect(JSON.parse(next.tasks[0]!.dependencies!)).toEqual([
      { source: "task", id: "work", lag_days: 0 },
    ]);
    expect(snapshot.tasks[0]!.dependencies).toBe(dependencies);
  });
  it("keeps snapshots and queued data separate, and clears only the signed-out account", async () => {
    await createVersionOneDatabase();
    setOfflineAccount({ id: "account-a", email: "a@example.test", name: "A", role: "member" });
    expect(getOfflineAccount()?.id).toBe("account-a");
    const change: OfflineChange = {
      id: "change-z",
      userId: "account-a",
      sequence: 0,
      table: "projects",
      action: "create",
      rowId: "project-a",
      base: null,
      row: { id: "project-a", name: "Offline project" },
    };
    const updated = applyChange(emptyWorkspace, change);
    const followup: OfflineChange = {
      ...change,
      id: "change-a",
      action: "update",
      base: change.row,
      row: { ...change.row, name: "Updated offline project" },
    };
    await Promise.all([
      persistChange("account-a", updated, change),
      saveSnapshot("account-b", emptyWorkspace),
      persistUpload("account-a", updated, {
        id: "upload-a",
        userId: "account-a",
        file: new Blob(["document"]),
        name: "document.txt",
        mime: "text/plain",
        meta: { id: "upload-a" },
      }),
    ]);
    await persistChange("account-a", applyChange(updated, followup), followup);

    expect((await loadSnapshot("account-a"))?.projects).toHaveLength(1);
    expect((await loadSnapshot("account-b"))?.projects).toHaveLength(0);
    expect(await listChanges("account-b")).toHaveLength(0);
    expect(await listUploads("account-b")).toHaveLength(0);
    expect((await listChanges("account-a")).map((item) => item.id)).toEqual([
      "change-z",
      "change-a",
    ]);
    expect((await listChanges("legacy-account"))[0]?.sequence).toBe(1);

    await clearAccountData("account-a");

    expect(await loadSnapshot("account-a")).toBeUndefined();
    expect(await listChanges("account-a")).toHaveLength(0);
    expect(await listUploads("account-a")).toHaveLength(0);
    expect(await loadSnapshot("account-b")).toBeDefined();
    await clearAccountData("legacy-account");
    clearOfflineAccount();
    expect(getOfflineAccount()).toBeNull();
  });

  it("keeps per-project snapshots isolated and only upgrades a matching legacy snapshot", async () => {
    const legacy: Workspace = {
      ...structuredClone(emptyWorkspace),
      projects: [
        {
          id: "legacy-project",
          name: "Legacy project",
          address: null,
          total_budget: 0,
          start_date: null,
          end_date: null,
        },
      ],
      tasks: [
        {
          id: "legacy-task",
          title: "Legacy task",
          assignee_id: null,
          trade_id: null,
          phase: null,
          priority: "mittel",
          status: "offen",
          due_date: null,
          notes: null,
          cost_item_id: null,
          document_id: null,
        },
      ],
    };
    await saveSnapshot("legacy-project-user", legacy);

    expect(await loadSnapshot("legacy-project-user", "another-project")).toBeUndefined();
    expect((await loadSnapshot("legacy-project-user", "legacy-project"))?.tasks[0]).toMatchObject({
      project_id: "legacy-project",
    });
    await clearAccountData("legacy-project-user");
  });

  it("initializes the funding ledger in old snapshots and queues funding changes without losing existing data", async () => {
    const legacy = structuredClone(emptyWorkspace);
    Reflect.deleteProperty(legacy, "funding_entries");
    await saveSnapshot("legacy-funding-account", legacy);
    const loaded = await loadSnapshot("legacy-funding-account");
    expect(loaded?.funding_entries).toEqual([]);
    if (!loaded) throw new Error("Missing restored snapshot");
    const change: OfflineChange = {
      id: "funding-change",
      userId: "legacy-funding-account",
      sequence: 0,
      table: "funding_entries",
      action: "create",
      rowId: "gift",
      base: null,
      row: {
        id: "gift",
        budget_pot_id: "grandma",
        amount: 10000,
        received_date: "2026-01-01",
        notes: null,
      },
    };
    await persistChange("legacy-funding-account", applyChange(loaded, change), change);
    expect((await loadSnapshot("legacy-funding-account"))?.funding_entries[0]?.amount).toBe(10000);
    expect((await listChanges("legacy-funding-account"))[0]?.table).toBe("funding_entries");
    await clearAccountData("legacy-funding-account");
  });
});

async function createVersionOneDatabase() {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("bauplan-offline", 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      database.createObjectStore("snapshots");
      const changes = database.createObjectStore("changes", { keyPath: "id" });
      changes.createIndex("userId", "userId");
      const uploads = database.createObjectStore("uploads", { keyPath: "id" });
      uploads.createIndex("userId", "userId");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const tx = db.transaction("changes", "readwrite");
  tx.objectStore("changes").put({
    id: "legacy-change",
    userId: "legacy-account",
    table: "projects",
    action: "create",
    rowId: "legacy-project",
    base: null,
    row: { id: "legacy-project", name: "Legacy change" },
  });
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
