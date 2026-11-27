"use client";

import { useMemo } from "react";
import { useSharedBridgeConnection } from "@/features/bridge-connection/ui/bridge-connection-provider";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import { TaskBoard } from "@/features/organisation/ui/task-board";
import type { BoardLive } from "@/features/organisation/ui/task-board-view";
import { tasksOnDisconnectedComputer } from "./disconnected-computer";
import { useLiveWork } from "./live-work-provider";
import { requestingDispatch } from "./task-actions";

/**
 * Fenêtre « Tâches » : seul endroit qui relie les tâches (`organisation`) au travail en direct
 * (`agent-sessions`) et à l'état de la liaison (`bridge-connection`). Le tableau reçoit des données
 * structurelles, et chaque travail confié demande aussitôt une répartition.
 */
export function TasksWindow() {
  const organisation = useOrganisation();
  const { linked, activities, permissions, requestDispatch } = useLiveWork();
  const { state } = useSharedBridgeConnection();
  const { tasks } = organisation;

  const live = useMemo<BoardLive>(
    () => ({
      activities,
      permissions: permissions.map(({ agentId, taskId }) => ({ agentId, taskId })),
      disconnectedTaskIds: tasksOnDisconnectedComputer(state.status, tasks),
      linked,
    }),
    [activities, permissions, state.status, tasks, linked],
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
      onReload={organisation.reload}
    />
  );
}
