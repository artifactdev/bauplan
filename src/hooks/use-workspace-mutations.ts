import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { QueryKey } from "@tanstack/react-query";
import { toast } from "sonner";
import { tr } from "@/i18n";
import {
  createRow,
  deleteRow,
  updateRow,
  uploadDocument,
  uploadDiaryMedia,
} from "@/lib/data.functions";
import {
  applyChange,
  getOfflineAccount,
  loadSnapshot,
  persistChange,
  persistUpload,
  signalOfflineQueueChange,
  type OfflineChange,
} from "@/lib/offline-store";
import {
  BOOL_COLS,
  cleanRow,
  TABLES,
  type Project,
  type TableName,
  type Workspace,
} from "@/lib/schema";
import { MAX_DIARY_MEDIA_BYTES, MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from "@/lib/limits";
import { DIARY_MEDIA_MIME_TYPES } from "@/lib/diary";
import { taskCompletionPatch, validateTaskDates } from "@/lib/tasks";
import { expenseDocumentLinks, expenseTransition } from "@/lib/expenses";
import {
  incomingDependencies,
  sameConsent,
  validateDependencyGraph,
  type DependencyConsent,
} from "@/lib/task-dependencies";
import { setActiveProjectId, useActiveProjectId } from "./use-project-selection";
import { EMPTY_WORKSPACE } from "./offline-workspace";

export function useMutations() {
  const qc = useQueryClient();
  const userId = getOfflineAccount()?.id;
  const activeProjectId = useActiveProjectId(userId);
  const key = ["ws", userId, activeProjectId];
  const done = (result: unknown) => {
    signalOfflineQueueChange();
    const queued =
      typeof result === "object" && result !== null && "queued" in result && result.queued === true;
    if (queued) {
      toast.success(tr("offline.saved_for_sync"));
      return qc.invalidateQueries({ queryKey: ["ws"], refetchType: "none" });
    }
    return qc.invalidateQueries({ queryKey: ["ws"] });
  };
  const onError = (e: Error) => toast.error(tr(e.message));

  const create = useMutation({
    networkMode: "always",
    mutationFn: async (v: { table: TableName; row: Record<string, unknown> }) => {
      if (v.table === "tasks") v = { ...v, row: taskCompletionPatch(v.row) };
      if (v.table === "tasks") validateTaskDates(v.row);
      if (v.table !== "projects" && !activeProjectId)
        throw new Error(tr("offline.no_active_project"));
      if (navigator.onLine)
        return createRow({
          data: {
            ...v,
            ...(v.table === "projects" ? {} : { projectId: activeProjectId }),
          },
        });
      const account = requireAccount(userId);
      const current =
        v.table === "projects"
          ? (qc.getQueryData<Workspace>(key) ??
            (await loadSnapshot(account.id, activeProjectId ?? undefined)) ??
            EMPTY_WORKSPACE)
          : await readCachedWorkspace(qc, key, account.id);
      const rowId = typeof v.row["id"] === "string" ? v.row["id"] : crypto.randomUUID();
      const projectId = v.table === "projects" ? undefined : activeProjectId!;
      const snapshotProjectId = projectId ?? rowId;
      const input =
        v.table === "expenses" ? expenseTransition(v.row, undefined, current.budget_pots) : v.row;
      const row = completeRow(v.table, {
        ...input,
        id: rowId,
        ...(projectId ? { project_id: projectId } : {}),
        created_at: new Date().toISOString(),
      });
      const project = v.table === "projects" ? toProject(row) : null;
      const change: OfflineChange = {
        id: crypto.randomUUID(),
        userId: account.id,
        sequence: 0,
        table: v.table,
        action: "create",
        rowId,
        projectId: projectId ?? null,
        base: null,
        row,
        syncGeneration: account.syncGeneration,
      };
      const next = project
        ? { ...EMPTY_WORKSPACE, projects: [...current.projects, project] }
        : applyChange(current, change);
      if (v.table === "tasks") validateDependencyGraph(next.tasks, next.events);
      await persistChange(account.id, next, change, snapshotProjectId);
      if (project) {
        qc.setQueryData<Project[]>(["projects", account.id], next.projects);
        qc.setQueryData(["ws", account.id, rowId], next);
      } else {
        qc.setQueryData(key, next);
      }
      return { id: rowId, queued: true };
    },
    onSuccess: (result, variables) => {
      if (
        variables.table === "projects" &&
        typeof result === "object" &&
        result !== null &&
        "id" in result &&
        typeof result.id === "string"
      ) {
        setActiveProjectId(userId, result.id);
        void qc.invalidateQueries({ queryKey: ["projects", userId] });
      }
      done(result);
    },
    onError,
  });

  const update = useMutation({
    networkMode: "always",
    mutationFn: async (v: { table: TableName; id: string; patch: Record<string, unknown> }) => {
      if (v.table !== "projects" && !activeProjectId)
        throw new Error(tr("offline.no_active_project"));
      if (navigator.onLine) {
        const previous = qc.getQueryData<Workspace>(key)?.tasks.find((task) => task.id === v.id);
        return updateRow({
          data: {
            ...v,
            ...(v.table === "tasks" ? { patch: taskCompletionPatch(v.patch, previous) } : {}),
            ...(v.table === "projects" ? {} : { projectId: activeProjectId }),
          },
        });
      }
      const account = requireAccount(userId);
      const current = await readCachedWorkspace(qc, key, account.id);
      const base = findRow(current, v.table, v.id);
      const patch =
        v.table === "expenses"
          ? expenseTransition(v.patch, base, current.budget_pots)
          : v.table === "tasks"
            ? taskCompletionPatch(v.patch, base)
            : v.patch;
      const row = { ...base, ...cleanRow(v.table, patch) };
      if (v.table === "tasks") validateTaskDates(row);
      const change: OfflineChange = {
        id: crypto.randomUUID(),
        userId: account.id,
        sequence: 0,
        table: v.table,
        action: "update",
        rowId: v.id,
        projectId: v.table === "projects" ? null : activeProjectId,
        base,
        row,
        syncGeneration: account.syncGeneration,
      };
      const next = applyChange(current, change);
      if (v.table === "tasks" || v.table === "events")
        validateDependencyGraph(next.tasks, next.events);
      await persistChange(account.id, next, change, activeProjectId ?? v.id);
      qc.setQueryData(key, next);
      return { ok: true, queued: true };
    },
    onSuccess: (result, variables) => {
      if (variables.table === "projects")
        void qc.invalidateQueries({ queryKey: ["projects", userId] });
      done(result);
    },
    onError,
  });

  const remove = useMutation({
    networkMode: "always",
    mutationFn: async (v: {
      table: TableName;
      id: string;
      dependencyConsent?: DependencyConsent;
    }) => {
      if (v.table !== "projects" && !activeProjectId)
        throw new Error(tr("offline.no_active_project"));
      if (navigator.onLine)
        return deleteRow({
          data: {
            ...v,
            ...(v.table === "projects" ? {} : { projectId: activeProjectId }),
          },
        });
      const account = requireAccount(userId);
      const current = await readCachedWorkspace(qc, key, account.id);
      const base = findRow(current, v.table, v.id);
      if (
        v.table === "documents" &&
        current.expenses.some((expense) =>
          expenseDocumentLinks(expense.document_links).some((link) => link.document_id === v.id),
        )
      )
        throw new Error("expenses.document_in_use");
      if (v.table === "tasks" || v.table === "events") {
        const incoming = incomingDependencies(current.tasks, {
          source: v.table === "tasks" ? "task" : "event",
          id: v.id,
        });
        if (
          (incoming.length || v.dependencyConsent !== undefined) &&
          !sameConsent(incoming, v.dependencyConsent)
        )
          throw new Error("dependencies.changed");
      }
      const change: OfflineChange = {
        id: crypto.randomUUID(),
        userId: account.id,
        sequence: 0,
        table: v.table,
        action: "delete",
        rowId: v.id,
        projectId: v.table === "projects" ? null : activeProjectId,
        base,
        row: null,
        syncGeneration: account.syncGeneration,
        dependencyConsent: v.dependencyConsent,
      };
      const next = applyChange(current, change);
      await persistChange(account.id, next, change, activeProjectId ?? v.id);
      qc.setQueryData(key, next);
      return { ok: true, queued: true };
    },
    onSuccess: done,
    onError,
  });

  const upload = useMutation({
    networkMode: "always",
    mutationFn: async (v: { file: File; meta: Record<string, unknown> }) => {
      if (v.file.size > MAX_UPLOAD_BYTES)
        throw new Error(tr("offline.file_too_large", { max: MAX_UPLOAD_MB }));
      if (!activeProjectId) throw new Error(tr("offline.no_active_project"));
      if (navigator.onLine) {
        const fd = new FormData();
        fd.append("file", v.file);
        fd.append("meta", JSON.stringify(v.meta));
        fd.append("projectId", activeProjectId);
        return uploadDocument({ data: fd });
      }
      const account = requireAccount(userId);
      const current = await readCachedWorkspace(qc, key, account.id);
      const id = crypto.randomUUID();
      const table = typeof v.meta["idea_id"] === "string" ? "idea_images" : "documents";
      const meta = cleanRow(table, {
        ...v.meta,
        project_id: activeProjectId,
        name: v.file.name,
        category: v.meta["category"] ?? "Sonstiges",
        storage_path: `offline:${id}`,
        mime_type: v.file.type || "application/octet-stream",
        size: v.file.size,
      });
      const documentRow = completeRow(table, {
        ...meta,
        id,
        created_at: new Date().toISOString(),
      });
      const next = applyChange(current, {
        id,
        userId: account.id,
        sequence: 0,
        table,
        action: "create",
        rowId: id,
        base: null,
        row: documentRow,
      });
      await persistUpload(account.id, next, {
        id,
        userId: account.id,
        file: v.file,
        name: v.file.name,
        mime: v.file.type || "application/octet-stream",
        meta: documentRow,
        projectId: activeProjectId,
        syncGeneration: account.syncGeneration,
      });
      qc.setQueryData(key, next);
      return { id, queued: true };
    },
    onSuccess: done,
    onError,
  });

  const diaryMediaUpload = useMutation({
    networkMode: "always",
    mutationFn: async (v: { file: File; diaryEntryId: string }) => {
      if (!v.file.size || v.file.size > MAX_DIARY_MEDIA_BYTES)
        throw new Error("diary.media_too_large");
      if (!DIARY_MEDIA_MIME_TYPES.has(v.file.type.toLowerCase()))
        throw new Error("diary.media_type_not_allowed");
      if (!activeProjectId) throw new Error(tr("offline.no_active_project"));
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const meta = completeRow("diary_media", {
        id,
        created_at: createdAt,
        project_id: activeProjectId,
        diary_entry_id: v.diaryEntryId,
        name: v.file.name,
        storage_path: `offline:${id}`,
        mime_type: v.file.type.toLowerCase(),
        size: v.file.size,
      });
      if (navigator.onLine) {
        const form = new FormData();
        form.append("file", v.file);
        form.append(
          "meta",
          JSON.stringify({ id, diary_entry_id: v.diaryEntryId, created_at: createdAt }),
        );
        form.append("projectId", activeProjectId);
        const account = getOfflineAccount();
        if (account && account.id === userId && account.syncGeneration)
          form.append("syncGeneration", account.syncGeneration);
        return uploadDiaryMedia({ data: form });
      }
      const account = requireAccount(userId);
      const current = await readCachedWorkspace(qc, key, account.id);
      if (!current.diary_entries.some((entry) => entry.id === v.diaryEntryId))
        throw new Error("diary.entry_not_found");
      const next = applyChange(current, {
        id,
        userId: account.id,
        sequence: 0,
        table: "diary_media",
        action: "create",
        rowId: id,
        projectId: activeProjectId,
        base: null,
        row: meta,
        syncGeneration: account.syncGeneration,
      });
      try {
        await persistUpload(account.id, next, {
          id,
          userId: account.id,
          file: v.file,
          name: v.file.name,
          mime: v.file.type.toLowerCase(),
          meta,
          projectId: activeProjectId,
          syncGeneration: account.syncGeneration,
        });
      } catch (error) {
        if (error instanceof Error && error.name === "QuotaExceededError")
          throw new Error("diary.offline_storage_full");
        throw error;
      }
      qc.setQueryData(key, next);
      return { id, queued: true };
    },
    onSuccess: done,
    onError,
  });

  return { create, update, remove, upload, diaryMediaUpload };
}

function requireAccount(userId: string | undefined) {
  const account = getOfflineAccount();
  if (!userId || !account || account.id !== userId)
    throw new Error(tr("offline.no_account_available_offline"));
  return account;
}

async function readCachedWorkspace(
  qc: ReturnType<typeof useQueryClient>,
  key: QueryKey,
  userId: string,
): Promise<Workspace> {
  const cached =
    qc.getQueryData<Workspace>(key) ?? (await loadSnapshot(userId, key[2] as string | undefined));
  if (!cached) throw new Error(tr("offline.saved_workspace_unavailable_offline"));
  return cached;
}

function completeRow(table: TableName, value: Record<string, unknown>) {
  const columns = Object.fromEntries(
    (TABLES[table] as readonly string[]).map((column) => [
      column,
      value[column] ?? (BOOL_COLS.has(column) ? false : null),
    ]),
  );
  return {
    id: value["id"],
    created_at: value["created_at"],
    ...cleanRow(table, { ...columns, ...value }),
  };
}

function toProject(row: Record<string, unknown>): Project {
  return {
    id: String(row["id"]),
    name: String(row["name"] ?? ""),
    address: typeof row["address"] === "string" ? row["address"] : null,
    total_budget: Number(row["total_budget"] ?? 0),
    start_date: typeof row["start_date"] === "string" ? row["start_date"] : null,
    end_date: typeof row["end_date"] === "string" ? row["end_date"] : null,
    weather_latitude: typeof row["weather_latitude"] === "number" ? row["weather_latitude"] : null,
    weather_longitude:
      typeof row["weather_longitude"] === "number" ? row["weather_longitude"] : null,
    weather_location_name:
      typeof row["weather_location_name"] === "string" ? row["weather_location_name"] : null,
  };
}

function findRow(workspace: Workspace, table: TableName, id: string) {
  const row = (workspace[table] as unknown as Record<string, unknown>[]).find(
    (item) => item["id"] === id,
  );
  if (!row) throw new Error(tr("offline.item_unavailable_offline_workspace"));
  return row;
}
