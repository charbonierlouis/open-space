"use client";

import { useMemo } from "react";
import { useSharedBridgeConnection } from "@/features/bridge-connection/ui/bridge-connection-provider";
import { useCompany } from "@/features/organisation/ui/company-provider";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import { TaskBoard } from "@/features/organisation/ui/task-board";
import { useWorkflowRuns } from "@/features/organisation/ui/workflow-runs-provider";
import type { BoardCeo } from "@/features/organisation/ui/task-board-actions";
import type { BoardLive } from "@/features/organisation/ui/task-board-view";
import { tasksOnDisconnectedComputer } from "./disconnected-computer";
import { useLiveWork } from "./live-work-provider";
import { unavailableToolsByTask } from "@/features/organisation/ui/tool-link-view";
import { requestingDispatch } from "./task-actions";

/**
 * Fenêtre « Tâches » : seul endroit qui relie les tâches (`organisation`) au travail en direct
 * (`agent-sessions`) et à l'état de la liaison (`bridge-connection`). Le tableau reçoit des données
 * structurelles, et chaque travail confié demande aussitôt une répartition.
 */
export function TasksWindow({ onOpenShop }: { onOpenShop: () => void }) {
  const organisation = useOrganisation();
  const {
    linked,
    activities,
    permissions,
    requestDispatch,
    ceo: liveCeo,
    toolLinks,
  } = useLiveWork();
  const { state: company, setCeoAutoAssign } = useCompany();
  const { state } = useSharedBridgeConnection();
  const workflows = useWorkflowRuns();
  const { tasks } = organisation;

  const live = useMemo<BoardLive>(
    () => ({
      activities,
      permissions: permissions.map(({ agentId, taskId }) => ({ agentId, taskId })),
      disconnectedTaskIds: tasksOnDisconnectedComputer(state.status, tasks),
      linked,
      unavailableTools: unavailableToolsByTask(toolLinks.state.unavailable),
    }),
    [activities, permissions, state.status, tasks, linked, toolLinks.state.unavailable],
  );

  const { createTask, updateTask, assignTask, unassignTask, changeTaskStatus, deleteTask } =
    organisation;
  const actions = useMemo(
    () =>
      requestingDispatch(
        { createTask, updateTask, assignTask, unassignTask, changeTaskStatus, deleteTask },
        requestDispatch,
      ),
    [
      createTask,
      updateTask,
      assignTask,
      unassignTask,
      changeTaskStatus,
      deleteTask,
      requestDispatch,
    ],
  );

  const autoAssign = company.status === "ready" && company.company.ceoAutoAssign;
  const ceo = useMemo<BoardCeo>(
    () => ({
      ...liveCeo,
      autoAssign,
      setAutoAssign: async (enabled) => (await setCeoAutoAssign(enabled)).ok,
    }),
    [liveCeo, autoAssign, setCeoAutoAssign],
  );

  return (
    <TaskBoard
      status={organisation.status}
      tasksStatus={organisation.tasksStatus}
      tasksTruncated={organisation.tasksTruncated}
      tasks={tasks}
      offices={organisation.offices}
      agentsByOffice={organisation.agentsByOffice}
      live={live}
      focusedOfficeId={organisation.focusedOfficeId}
      actions={actions}
      ceo={ceo}
      workflows={workflows}
      onOpenShop={onOpenShop}
      onReload={organisation.reload}
    />
  );
}
