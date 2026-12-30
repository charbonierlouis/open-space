"use client";

import { useMemo } from "react";
import { useSharedBridgeConnection } from "@/features/bridge-connection/ui/bridge-connection-provider";
import { useCompany } from "@/features/organisation/ui/company-provider";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import { TaskBoard } from "@/features/organisation/ui/task-board";
import { useRoutines } from "@/features/organisation/ui/use-routines";
import { dispatchCapacity } from "@/features/organisation/domain/agent-limit";
import { err, ok } from "@/features/organisation/domain/result";
import { useWorkflowRuns } from "@/features/organisation/ui/workflow-runs-provider";
import type { BoardCeo, BoardRoutines } from "@/features/organisation/ui/task-board-actions";
import type { BoardLive } from "@/features/organisation/ui/task-board-view";
import type { FocusRequest } from "@/features/organisation/ui/task-board-focus";
import { tasksOnDisconnectedComputer } from "./disconnected-computer";
import { useLiveWork } from "./live-work-provider";
import { unavailableToolsByTask } from "@/features/organisation/ui/tool-link-view";
import { abandoningPause, requestingDispatch } from "./task-actions";

/**
 * Fenêtre « Tâches » : seul endroit qui relie les tâches (`organisation`) au travail en direct
 * (`agent-sessions`) et à l'état de la liaison (`bridge-connection`). Le tableau reçoit des données
 * structurelles, et chaque travail confié demande aussitôt une répartition.
 */
export function TasksWindow({
  onOpenShop,
  onOpenRoutines,
  onAnswerQuestion,
  focusRequest = null,
}: {
  onOpenShop: () => void;
  /** Ouvre la fenêtre « Routines » (sur une routine, si l'identifiant est donné). */
  onOpenRoutines: (routineId: string | null) => void;
  /** Ouvre le panneau de l'agent qui pose une question. */
  onAnswerQuestion: (agentId: string) => void;
  /** Demande « Voir la tâche » de la discussion avec le CEO : la carte visée reçoit le focus (à chaque clic). */
  focusRequest?: FocusRequest | null;
}) {
  const organisation = useOrganisation();
  const {
    linked,
    activities,
    permissions,
    requestDispatch,
    ceo: liveCeo,
    toolLinks,
    usage,
    computerCapacity,
    interrupt,
  } = useLiveWork();
  const { state: company, setCeoAutoAssign } = useCompany();
  const { state } = useSharedBridgeConnection();
  const workflows = useWorkflowRuns();
  const { tasks } = organisation;
  const { state: routinesState, timeZone, save: saveRoutine } = useRoutines();

  // La même limite que la répartition : le réglage, plafonné par l'ordinateur relié.
  const maxAgents =
    company.status === "ready"
      ? dispatchCapacity(company.company.maxConcurrentAgents, computerCapacity ?? Infinity)
      : undefined;
  const usagePaused = usage.state.pause !== null;
  const live = useMemo<BoardLive>(
    () => ({
      activities,
      permissions: permissions.map(({ agentId, taskId }) => ({ agentId, taskId })),
      disconnectedTaskIds: tasksOnDisconnectedComputer(state.status, tasks),
      linked,
      maxAgents,
      usagePaused,
      unavailableTools: unavailableToolsByTask(toolLinks.state.unavailable),
    }),
    [
      activities,
      permissions,
      state.status,
      tasks,
      linked,
      maxAgents,
      usagePaused,
      toolLinks.state.unavailable,
    ],
  );

  const {
    createTask,
    updateTask,
    assignTask,
    assignTaskToGroup,
    unassignTask,
    changeTaskStatus,
    deleteTask,
  } = organisation;
  const actions = useMemo(
    () =>
      requestingDispatch(
        abandoningPause(
          {
            createTask,
            updateTask,
            assignTask,
            assignTaskToGroup,
            unassignTask,
            changeTaskStatus,
            deleteTask,
          },
          (taskId) =>
            tasks.find((task) => task.id === taskId && task.pausedAt !== null)?.agentId ?? null,
          { linked, interrupt },
        ),
        requestDispatch,
      ),
    [
      createTask,
      updateTask,
      assignTask,
      assignTaskToGroup,
      unassignTask,
      changeTaskStatus,
      deleteTask,
      requestDispatch,
      tasks,
      linked,
      interrupt,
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

  const routines = useMemo<BoardRoutines>(() => {
    const list = routinesState.status === "ready" ? routinesState.routines : [];
    return {
      count: list.length,
      byId: Object.fromEntries(list.map((routine) => [routine.id, routine])),
      timeZone,
      create: async (values) => {
        const saved = await saveRoutine(values, null);
        if (!saved.ok) return err(saved.error.summary);
        return saved.value ? ok(saved.value) : err("La routine n'a pas pu être créée.");
      },
      open: onOpenRoutines,
    };
  }, [routinesState, timeZone, saveRoutine, onOpenRoutines]);

  return (
    <TaskBoard
      status={organisation.status}
      tasksStatus={organisation.tasksStatus}
      tasksTruncated={organisation.tasksTruncated}
      tasks={tasks}
      offices={organisation.offices}
      agentsByOffice={organisation.agentsByOffice}
      groups={organisation.groups}
      groupsStatus={organisation.groupsStatus}
      live={live}
      focusedOfficeId={organisation.focusedOfficeId}
      actions={actions}
      ceo={ceo}
      workflows={workflows}
      routines={routines}
      focusRequest={focusRequest}
      onOpenShop={onOpenShop}
      onAnswerQuestion={onAnswerQuestion}
      onReload={organisation.reload}
    />
  );
}
