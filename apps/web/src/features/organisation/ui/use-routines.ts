"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Id } from "@open-space/shared/domain";
import type { CompanyApiFailure } from "../application/company-api";
import type { RoutineListing, RoutineRun } from "../application/routine-api";
import { err, ok, type Result } from "../domain/result";
import type { TaskView } from "../domain/task";
import { composeWorkflows } from "./compose-workflows";
import { composeRoutines } from "./compose-routines";
import { composeWorkflowRuns } from "./compose-workflow-runs";
import { useOrganisation } from "./organisation-provider";
import type { RoutineFormContext, RoutineFormValues } from "./routine-form-view";
import { removeRoutine, upsertRoutine, type RoutineNames } from "./routine-list-view";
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
  const [workflows, setWorkflows] = useState<readonly { id: string; name: string }[]>([]);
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
    void workflowApi.list().then((result) => {
      if (active && result.ok) {
        setWorkflows(result.value.map((workflow) => ({ id: workflow.id, name: workflow.name })));
      }
    });
    return () => {
      active = false;
    };
  }, [api, workflowApi, attempt]);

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
      workflows: Object.fromEntries(workflows.map((workflow) => [workflow.id, workflow.name])),
    }),
    [agents, offices, workflows],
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
      existing,
    }),
    [agents, ceoOfficeId],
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

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((count) => count + 1);
  }, []);

  return {
    state,
    names,
    agents,
    workflows,
    timeZone,
    contextFor,
    save,
    setActive,
    remove,
    runNow,
    actOnBlocked,
    history,
    retry,
  };
}
