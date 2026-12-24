"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Id } from "@open-space/shared/domain";
import type { CompanyApiFailure } from "../application/company-api";
import type { RoutineListing, RoutineRun } from "../application/routine-api";
import { err, ok, type Result } from "../domain/result";
import type { TaskView } from "../domain/task";
import type { WorkflowRunView } from "../application/workflow-run-api";
import type { Agent } from "../domain/agent";
import type { AgentGroup } from "../domain/agent-group";
import type { Workflow } from "../domain/workflow";
import { composeAgentsReader, composeWorkflows } from "./compose-workflows";
import { composeRoutines } from "./compose-routines";
import { composeWorkflowRuns } from "./compose-workflow-runs";
import { useOrganisation } from "./organisation-provider";
import type { RoutineFormContext, RoutineFormValues } from "./routine-form-view";
import { removeRoutine, upsertRoutine, type RoutineNames } from "./routine-list-view";
import { workflowOptions } from "./routine-workflow-options";
import type { WorkflowCatalogue } from "./routine-workflow-field";
import { routineFailureMessage, saveRoutine, type RoutineSaveError } from "./routine-save";

export type RoutinesState =
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly failure: CompanyApiFailure }
  | {
      readonly status: "ready";
      readonly routines: readonly RoutineListing[];
      readonly now: number;
    };

/** Le fuseau du navigateur, proposé par défaut (modifiable dans le formulaire). */
export const browserTimeZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

/**
 * Les routines de l'entreprise, avec les noms des agents, bureaux et workflows, et les actions : créer
 * ou modifier (validé par le domaine), mettre en pause ou reprendre, supprimer, lancer une fois, lire
 * l'historique. L'état se met à jour sans rechargement.
 */
export function useRoutines() {
  const [api] = useState(composeRoutines);
  const [workflowApi] = useState(composeWorkflows);
  const [runApi] = useState(composeWorkflowRuns);
  const { offices, agentsByOffice } = useOrganisation();
  const [state, setState] = useState<RoutinesState>({ status: "loading" });
  const [agentsReader] = useState(composeAgentsReader);
  const [loaded, setLoaded] = useState<
    | { status: "loading" | "error" }
    | {
        status: "ready";
        workflows: readonly Workflow[];
        agents: readonly Agent[];
        groups: readonly AgentGroup[] | null;
      }
  >({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [timeZone] = useState(browserTimeZone);

  useEffect(() => {
    let active = true;
    void api.list().then((result) => {
      if (!active) return;
      setState(
        result.ok
          ? { status: "ready", routines: result.value, now: Date.now() }
          : { status: "error", failure: result.error },
      );
    });
    // Workflows et agents ensemble : sans les agents, on ne sait pas si un workflow est à réparer.
    void Promise.all([
      workflowApi.list(),
      agentsReader.listAgents(),
      agentsReader.listGroups(),
    ]).then(([flows, people, teams]) => {
      if (!active) return;
      setLoaded((current) =>
        flows.ok && people.ok
          ? {
              status: "ready",
              workflows: flows.value,
              agents: people.value,
              groups: teams.ok ? teams.value : null,
            }
          : current.status === "ready"
            ? current
            : { status: "error" },
      );
    });
    return () => {
      active = false;
    };
  }, [api, workflowApi, agentsReader, attempt]);

  const catalogue = useMemo<WorkflowCatalogue>(
    () =>
      loaded.status === "ready"
        ? {
            status: "ready",
            options: workflowOptions(loaded.workflows, loaded.agents, loaded.groups),
          }
        : { status: loaded.status },
    [loaded],
  );
  const options = catalogue.status === "ready" ? catalogue.options : null;

  const agents = useMemo(
    () =>
      Object.values(agentsByOffice)
        .flat()
        .filter((agent) => agent.kind !== "ceo" && agent.officeId !== null)
        .map((agent) => ({
          id: agent.id,
          name: agent.name,
          role: agent.role,
          officeId: agent.officeId as Id,
        })),
    [agentsByOffice],
  );
  const ceoOfficeId = useMemo(
    () => offices.find((office) => office.kind === "ceo")?.id ?? null,
    [offices],
  );
  const names = useMemo<RoutineNames>(
    () => ({
      agents: Object.fromEntries(agents.map((agent) => [agent.id, agent.name])),
      offices: Object.fromEntries(offices.map((office) => [office.id, office.name])),
      workflows: Object.fromEntries((options ?? []).map((option) => [option.id, option.name])),
      workflowsKnown: options !== null,
    }),
    [agents, offices, options],
  );

  const change = useCallback((update: (list: readonly RoutineListing[]) => RoutineListing[]) => {
    setState((current) =>
      current.status === "ready" ? { ...current, routines: update(current.routines) } : current,
    );
  }, []);

  const contextFor = useCallback(
    (existing: RoutineListing | null): RoutineFormContext => ({
      now: Date.now(),
      agents,
      ceoOfficeId,
      workflows: options,
      existing,
    }),
    [agents, ceoOfficeId, options],
  );

  /** Crée (`existing` absent) ou modifie ; `null` : rien n'avait changé. */
  const save = useCallback(
    async (
      values: RoutineFormValues,
      existing: RoutineListing | null,
    ): Promise<Result<RoutineListing | null, RoutineSaveError>> => {
      const saved = await saveRoutine({ api, values, context: contextFor(existing) });
      if (saved.ok && saved.value) {
        const routine = saved.value;
        change((list) => upsertRoutine(list, routine));
      }
      return saved;
    },
    [api, change, contextFor],
  );

  const setActive = useCallback(
    async (routine: RoutineListing, active: boolean): Promise<Result<void, string>> => {
      const updated = await api.update(routine.id, { status: active ? "active" : "paused" });
      if (!updated.ok) return err(routineFailureMessage(updated.error));
      change((list) => upsertRoutine(list, updated.value));
      return ok(undefined);
    },
    [api, change],
  );

  const remove = useCallback(
    async (id: Id): Promise<Result<void, string>> => {
      const removed = await api.remove(id);
      if (!removed.ok) return err(routineFailureMessage(removed.error));
      change((list) => removeRoutine(list, id));
      return ok(undefined);
    },
    [api, change],
  );

  /** « Lancer une fois pour essayer » ; la liste est relue (dernier résultat). */
  const runNow = useCallback(
    async (id: Id): Promise<Result<TaskView, string>> => {
      const ran = await api.runNow(id);
      if (!ran.ok) return err(routineFailureMessage(ran.error));
      setAttempt((count) => count + 1);
      return ok(ran.value);
    },
    [api],
  );

  /** « Relancer l'étape » / « Arrêter le workflow » d'une routine bloquée ; la liste est relue ensuite. */
  const actOnBlocked = useCallback(
    async (taskId: Id, action: "retry" | "stop"): Promise<Result<void, string>> => {
      const done = await (action === "retry" ? runApi.retry(taskId) : runApi.stop(taskId));
      if (!done.ok) return err(routineFailureMessage(done.error));
      setAttempt((count) => count + 1);
      return ok(undefined);
    },
    [runApi],
  );

  const history = useCallback(
    (id: Id, limit: number): Promise<Result<RoutineRun[], CompanyApiFailure>> =>
      api.history(id, limit),
    [api],
  );

  /** L'exécution de workflow d'une ligne de l'historique ; `null` si la tâche n'en a pas. */
  const runOf = useCallback(
    (taskId: Id): Promise<Result<WorkflowRunView | null, CompanyApiFailure>> => runApi.get(taskId),
    [runApi],
  );

  const retryCatalogue = useCallback(() => {
    setLoaded({ status: "loading" });
    setAttempt((count) => count + 1);
  }, []);

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((count) => count + 1);
  }, []);

  return {
    state,
    names,
    agents,
    /** Tous les agents de l'entreprise, sans bureau compris : ils nomment les étapes d'une exécution. */
    allAgents: loaded.status === "ready" ? loaded.agents : agents,
    /** Les groupes, qui nomment aussi les étapes ; `null` : pas lus. */
    allGroups: loaded.status === "ready" ? loaded.groups : null,
    catalogue,
    retryCatalogue,
    timeZone,
    contextFor,
    save,
    setActive,
    remove,
    runNow,
    actOnBlocked,
    history,
    runOf,
    retry,
  };
}
