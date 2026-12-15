import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { tr } from "@/i18n";
import i18n from "@/i18n";
import { getAuthState } from "@/lib/auth.functions";
import {
  getProjects,
  getWorkspace,
  syncWorkspaceChanges,
  uploadDocument,
  uploadDiaryMedia,
} from "@/lib/data.functions";
import {
  applyChange,
  clearOfflineAccount,
  getOfflineAccount,
  loadSnapshot,
  saveSnapshot,
  signalOfflineQueueChange,
  OFFLINE_QUEUE_CHANGE_EVENT,
  type OfflineChange,
} from "@/lib/offline-store";
import type { Workspace } from "@/lib/schema";
import { incomingDependencies, type DependencyConsent } from "@/lib/task-dependencies";
import { useActiveProjectId } from "./use-project-selection";
import { mergePendingWorkspace } from "./offline-workspace";

export function useOfflineSync(userId: string) {
  const qc = useQueryClient();
  const activeProjectId = useActiveProjectId(userId);
  const [online, setOnline] = useState(typeof navigator === "undefined" || navigator.onLine);
  const [pending, setPending] = useState(0);
  const [conflicts, setConflicts] = useState<OfflineChange[]>([]);
  const [syncing, setSyncing] = useState(false);
  const syncingRef = useRef(false);

  const refresh = useCallback(async () => {
    const [changes, uploads] = await Promise.all([
      import("@/lib/offline-store").then((store) => store.listChanges(userId)),
      import("@/lib/offline-store").then((store) => store.listUploads(userId)),
    ]);
    setPending(changes.length + uploads.length);
    setConflicts(changes.filter((change) => change.conflict !== undefined));
  }, [userId]);

  const sync = useCallback(async () => {
    if (!navigator.onLine || syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    try {
      const auth = await getAuthState();
      const user = auth.user;
      if (!user || user.id !== userId || (user.role !== "admin" && user.role !== "member")) {
        clearOfflineAccount();
        window.location.href = "/auth";
        throw new Error(tr("offline.session_no_longer_active"));
      }
      const store = await import("@/lib/offline-store");
      const projects = await getProjects();
      const legacyProjectId = projects[0]?.id;
      const queuedProjects = (await store.listChanges(userId)).filter(
        (change) => change.table === "projects" && change.conflict === undefined,
      );
      for (const change of queuedProjects) {
        const [result] = await syncWorkspaceChanges({
          data: {
            changes: [
              {
                id: change.id,
                table: change.table,
                action: change.action,
                rowId: change.rowId,
                base: change.base,
                row: change.row,
                projectId: change.projectId ?? null,
                syncGeneration: change.syncGeneration ?? null,
                dependencyConsent: change.dependencyConsent,
              },
            ],
          },
        });
        if (result?.applied) await store.removeChange(change.id);
        else {
          await store.saveChange({ ...change, conflict: result?.current ?? null });
          return;
        }
      }
      const applyQueuedChanges = async (
        changes: OfflineChange[],
        uploadedFiles?: Map<string, { storage_path: string; created_at: string }>,
      ) => {
        for (const change of changes) {
          if (!change.projectId) {
            const projectId =
              (typeof change.row?.["project_id"] === "string" ? change.row["project_id"] : null) ??
              (typeof change.base?.["project_id"] === "string"
                ? change.base["project_id"]
                : null) ??
              legacyProjectId;
            if (!projectId) throw new Error(tr("offline.no_active_project"));
            change.projectId = projectId;
            if (change.row) change.row["project_id"] = projectId;
            await store.saveChange(change);
          }
          const uploadedFile = uploadedFiles?.get(change.rowId);
          if (
            (change.table === "documents" ||
              change.table === "idea_images" ||
              change.table === "diary_media") &&
            uploadedFile
          ) {
            const { conflict: _conflict, ...withoutConflict } = change;
            const rebased = {
              ...withoutConflict,
              base: change.base ? { ...change.base, ...uploadedFile } : null,
              row: change.row ? { ...change.row, ...uploadedFile } : null,
            };
            await store.saveChange(rebased);
            Object.assign(change, rebased);
          }
          const [result] = await syncWorkspaceChanges({
            data: {
              changes: [
                {
                  id: change.id,
                  table: change.table,
                  action: change.action,
                  rowId: change.rowId,
                  base: change.base,
                  row: change.row,
                  projectId: change.projectId ?? null,
                  syncGeneration: change.syncGeneration ?? null,
                  dependencyConsent: change.dependencyConsent,
                },
              ],
            },
          });
          if (result?.applied) await store.removeChange(change.id);
          else {
            await store.saveChange({ ...change, conflict: result?.current ?? null });
            return false;
          }
        }
        return true;
      };
      const pendingChanges = (await store.listChanges(userId)).filter(
        (change) => change.table !== "projects" && change.conflict === undefined,
      );
      const diaryDependencies = pendingChanges.filter(
        (change) =>
          ["tasks", "events", "trades"].includes(change.table) && change.action !== "delete",
      );
      if (!(await applyQueuedChanges(diaryDependencies))) return;
      const uploads = (await store.listUploads(userId)).sort(
        (left, right) =>
          Number(typeof left.meta["diary_entry_id"] === "string") -
          Number(typeof right.meta["diary_entry_id"] === "string"),
      );
      const uploadedFiles = new Map<string, { storage_path: string; created_at: string }>();
      let diaryRowsApplied = false;
      for (const upload of uploads) {
        if (typeof upload.meta["diary_entry_id"] === "string" && !diaryRowsApplied) {
          const dependencies = (await store.listChanges(userId)).filter(
            (change) =>
              change.table !== "projects" &&
              change.table !== "diary_media" &&
              change.action !== "delete" &&
              change.conflict === undefined,
          );
          if (!(await applyQueuedChanges(dependencies, uploadedFiles))) return;
          diaryRowsApplied = true;
        }
        const projectId =
          upload.projectId ??
          (typeof upload.meta["project_id"] === "string"
            ? upload.meta["project_id"]
            : legacyProjectId);
        if (!projectId) throw new Error(tr("offline.no_active_project"));
        if (!upload.projectId) {
          upload.projectId = projectId;
          upload.meta = { ...upload.meta, project_id: projectId };
          await store.saveUpload(upload);
        }
        const form = new FormData();
        form.append("file", upload.file, upload.name);
        const diaryEntryId = upload.meta["diary_entry_id"];
        if (typeof diaryEntryId === "string") {
          form.append(
            "meta",
            JSON.stringify({
              id: upload.id,
              diary_entry_id: diaryEntryId,
              created_at: upload.meta["created_at"],
            }),
          );
        } else {
          form.append("meta", JSON.stringify(upload.meta));
        }
        form.append("projectId", projectId);
        if (upload.syncGeneration) form.append("syncGeneration", upload.syncGeneration);
        const result =
          typeof diaryEntryId === "string"
            ? await uploadDiaryMedia({ data: form })
            : await uploadDocument({ data: form });
        uploadedFiles.set(upload.id, {
          storage_path: result.storage_path,
          created_at: result.created_at,
        });
        await store.removeUpload(upload.id);
      }
      const changes = (await store.listChanges(userId)).filter(
        (change) => change.table !== "projects",
      );
      const waiting = changes.filter((change) => change.conflict === undefined);
      for (const change of waiting) {
        if (!change.projectId) {
          const projectId =
            (typeof change.row?.["project_id"] === "string" ? change.row["project_id"] : null) ??
            (typeof change.base?.["project_id"] === "string" ? change.base["project_id"] : null) ??
            legacyProjectId;
          if (!projectId) throw new Error(tr("offline.no_active_project"));
          change.projectId = projectId;
          if (change.row) change.row["project_id"] = projectId;
          await store.saveChange(change);
        }
        const uploadedFile = uploadedFiles.get(change.rowId);
        if (
          (change.table === "documents" ||
            change.table === "idea_images" ||
            change.table === "diary_media") &&
          uploadedFile
        ) {
          const { conflict: _conflict, ...withoutConflict } = change;
          const rebased = {
            ...withoutConflict,
            base: change.base ? { ...change.base, ...uploadedFile } : null,
            row: change.row ? { ...change.row, ...uploadedFile } : null,
          };
          await store.saveChange(rebased);
          Object.assign(change, rebased);
        }
        const [result] = await syncWorkspaceChanges({
          data: {
            changes: [
              {
                id: change.id,
                table: change.table,
                action: change.action,
                rowId: change.rowId,
                base: change.base,
                row: change.row,
                projectId: change.projectId ?? null,
                syncGeneration: change.syncGeneration ?? null,
                dependencyConsent: change.dependencyConsent,
              },
            ],
          },
        });
        if (result?.applied) await store.removeChange(change.id);
        else {
          await store.saveChange({ ...change, conflict: result?.current ?? null });
          break;
        }
      }
      await qc.invalidateQueries({ queryKey: ["projects", userId] });
      await qc.invalidateQueries({ queryKey: ["ws", userId] });
    } catch (error) {
      toast.error(
        error instanceof Error ? tr(error.message) : tr("offline.offline_synchronization_failed"),
      );
    } finally {
      syncingRef.current = false;
      setSyncing(false);
      try {
        await refresh();
      } catch (error) {
        toast.error(
          error instanceof Error ? tr(error.message) : tr("offline.not_load_offline_status"),
        );
      }
    }
  }, [qc, refresh, userId]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      void sync();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener(OFFLINE_QUEUE_CHANGE_EVENT, refresh);
    void refresh();
    if (navigator.onLine) void sync();
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener(OFFLINE_QUEUE_CHANGE_EVENT, refresh);
    };
  }, [refresh, sync]);

  const resolveConflict = async (keepLocal: boolean) => {
    const conflict = conflicts[0];
    if (!conflict) return;
    const store = await import("@/lib/offline-store");
    const snapshotProjectId =
      conflict.projectId ?? (conflict.table === "projects" ? conflict.rowId : activeProjectId);
    if (!snapshotProjectId) throw new Error(tr("offline.no_active_project"));
    if (keepLocal) {
      let dependencyConsent = conflict.dependencyConsent;
      if (
        conflict.action === "delete" &&
        (conflict.table === "tasks" || conflict.table === "events")
      ) {
        const workspace = await getWorkspace({ data: { projectId: snapshotProjectId } });
        dependencyConsent = incomingDependencies(workspace.tasks, {
          source: conflict.table === "tasks" ? "task" : "event",
          id: conflict.rowId,
        });
        if (
          dependencyConsent.length &&
          !confirm(
            i18n.t("deleteLinks", {
              ns: "construction",
              names: dependencyConsent
                .map((link) => workspace.tasks.find((task) => task.id === link.id)?.title)
                .join(", "),
            }),
          )
        )
          return;
      }
      const { conflict: _conflict, ...rebased } = conflict;
      if (conflict.action === "delete" && conflict.conflict === null) {
        await store.removeChange(conflict.id);
      } else {
        const action =
          conflict.action === "create" && conflict.conflict !== null
            ? "update"
            : conflict.action === "update" && conflict.conflict === null
              ? "create"
              : conflict.action;
        await store.saveChange({
          ...rebased,
          action,
          base: conflict.conflict ?? null,
          dependencyConsent,
        });
      }
    } else {
      await store.removeChange(conflict.id);
      const current = await loadSnapshot(userId, snapshotProjectId ?? undefined);
      if (current) {
        const serverRow = conflict.conflict ?? null;
        const localRows = current[conflict.table] as unknown as { id: string }[];
        const serverChange: OfflineChange = {
          id: crypto.randomUUID(),
          userId,
          sequence: 0,
          table: conflict.table,
          action:
            serverRow === null
              ? "delete"
              : localRows.some((row) => row.id === conflict.rowId)
                ? "update"
                : "create",
          rowId: conflict.rowId,
          projectId: conflict.projectId ?? null,
          base: null,
          row: serverRow,
          syncGeneration: getOfflineAccount()?.syncGeneration,
        };
        const restored = applyChange(current, serverChange);
        const workspace = await mergePendingWorkspace(
          userId,
          restored,
          snapshotProjectId ?? undefined,
        );
        await saveSnapshot(userId, workspace, snapshotProjectId ?? undefined);
        qc.setQueryData(["ws", userId, snapshotProjectId], workspace);
      }
    }
    await refresh();
    if (keepLocal) await sync();
    else await qc.invalidateQueries({ queryKey: ["ws", userId] });
  };

  return { online, pending, conflicts, syncing, sync, resolveConflict };
}
