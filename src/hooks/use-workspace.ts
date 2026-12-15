import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { tr } from "@/i18n";
import { getProjects, getWorkspace } from "@/lib/data.functions";
import {
  getOfflineAccount,
  loadProjectListSnapshot,
  loadSnapshot,
  saveSnapshot,
} from "@/lib/offline-store";
import type { Project, Workspace } from "@/lib/schema";
import { normalizeLegacyExpense } from "@/lib/expenses";
import { setActiveProjectId, useActiveProjectId } from "./use-project-selection";
import { EMPTY_WORKSPACE, mergePendingWorkspace } from "./offline-workspace";

export { useOfflineSync } from "./use-offline-sync";
export { useMutations } from "./use-workspace-mutations";

export function useWorkspace() {
  const userId = getOfflineAccount()?.id;
  const activeProjectId = useActiveProjectId(userId);
  const projectsQuery = useQuery<Project[]>({
    queryKey: ["projects", userId],
    queryFn: async () => {
      if (!userId) throw new Error(tr("offline.no_account_available_offline"));
      if (!navigator.onLine) {
        const projects = await loadProjectListSnapshot(userId);
        if (!projects) throw new Error(tr("offline.saved_workspace_unavailable_offline"));
        return projects;
      }
      return getProjects();
    },
    enabled: !!userId,
  });
  useEffect(() => {
    const projects = projectsQuery.data;
    if (!projects || projects.some((project) => project.id === activeProjectId)) return;
    setActiveProjectId(userId, projects[0]?.id ?? null);
  }, [activeProjectId, projectsQuery.data, userId]);
  const q = useQuery<Workspace>({
    queryKey: ["ws", userId, activeProjectId],
    queryFn: async () => {
      if (!userId) throw new Error(tr("offline.no_account_available_offline"));
      if (!activeProjectId) return EMPTY_WORKSPACE;
      if (!navigator.onLine) {
        const cached = await loadSnapshot(userId, activeProjectId);
        if (!cached) throw new Error(tr("offline.saved_workspace_unavailable_offline"));
        return { ...cached, expenses: cached.expenses.map(normalizeLegacyExpense) };
      }
      const workspace = await mergePendingWorkspace(
        userId,
        (await getWorkspace({ data: { projectId: activeProjectId } })) as Workspace,
        activeProjectId,
      );
      const normalized = { ...workspace, expenses: workspace.expenses.map(normalizeLegacyExpense) };
      await saveSnapshot(userId, normalized, activeProjectId);
      return normalized;
    },
    enabled: !!userId && !!activeProjectId,
  });
  const projectWorkspace = q.data ?? EMPTY_WORKSPACE;
  const activeProject = projectWorkspace.projects.find((project) => project.id === activeProjectId);
  const ws = activeProject
    ? {
        ...projectWorkspace,
        projects: [
          activeProject,
          ...projectWorkspace.projects.filter((project) => project.id !== activeProject.id),
        ],
      }
    : projectWorkspace;
  return {
    ...q,
    isLoading: projectsQuery.isLoading || (!!activeProjectId && q.isLoading),
    isError: projectsQuery.isError || q.isError,
    error: projectsQuery.error ?? q.error,
    refetch: projectsQuery.isError ? projectsQuery.refetch : q.refetch,
    projects: projectsQuery.data ?? [],
    projectId: activeProjectId,
    ws,
  };
}
