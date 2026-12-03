"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Id } from "@open-space/shared/domain";
import type { CompanyApiFailure } from "../application/company-api";
import type { WorkflowRunView } from "../application/workflow-run-api";
import type { Result } from "../domain/result";
import type { Workflow } from "../domain/workflow";
import { composeWorkflowRuns } from "./compose-workflow-runs";
import { composeWorkflows } from "./compose-workflows";
import { useOrganisation } from "./organisation-provider";
import {
  activeRuns,
  idsToLoad,
  pruneRuns,
  recordRun,
  taskKey,
  type RunsState,
} from "./workflow-runs-state";

type Outcome<T> = Promise<Result<T, CompanyApiFailure>>;

/** Le suivi des workflows, pour le tableau, la boutique et le panneau de l'agent (#75). */
export interface WorkflowRuns {
  /** Les exécutions connues, par tâche (les tâches « En cours » sont lues d'office). */
  readonly runs: Readonly<Record<Id, WorkflowRunView>>;
  /** Lit l'exécution d'une tâche (à valider : à l'ouverture de son résultat). */
  load: (taskId: Id) => Promise<void>;
  /** Les workflows (par défaut et de l'entreprise), pour le choix au lancement. */
  listWorkflows: () => Outcome<Workflow[]>;
  launch: (taskId: Id, workflowId: string) => Outcome<WorkflowRunView>;
  retry: (taskId: Id) => Outcome<WorkflowRunView>;
  stop: (taskId: Id) => Outcome<WorkflowRunView>;
}

const WorkflowRunsContext = createContext<WorkflowRuns | null>(null);

/**
 * Fournit le suivi des workflows. Les exécutions se lisent pour les tâches « En cours » et se relisent
 * quand la tâche change (le travail en direct relit déjà les tâches à chaque fin d'étape) : aucun canal
 * de plus. `onChanged` est appelé après un lancement, une relance ou un arrêt (relire les tâches,
 * répartir sans attendre) ; la composition (`src/app`) le branche sur le travail en direct.
 */
export function WorkflowRunsProvider({
  onChanged,
  children,
}: {
  onChanged: () => void;
  children: ReactNode;
}) {
  const { tasks } = useOrganisation();
  const [api] = useState(composeWorkflowRuns);
  const [workflowApi] = useState(composeWorkflows);
  const [state, setState] = useState<RunsState>({});
  const inFlight = useRef(new Set<string>());
  const latest = useRef({ tasks, state, onChanged });
  useEffect(() => {
    latest.current = { tasks, state, onChanged };
  });

  const read = useCallback(
    async (taskId: Id, key: string) => {
      const flight = `${taskId}:${key}`;
      if (inFlight.current.has(flight)) return;
      inFlight.current.add(flight);
      try {
        const result = await api.get(taskId);
        if (result.ok) setState((current) => recordRun(current, taskId, key, result.value));
      } finally {
        inFlight.current.delete(flight);
      }
    },
    [api],
  );

  useEffect(() => {
    for (const id of idsToLoad(tasks, state)) {
      const task = tasks.find((candidate) => candidate.id === id);
      if (task) void read(id, taskKey(task));
    }
  }, [tasks, state, read]);

  const load = useCallback(
    async (taskId: Id) => {
      const { tasks: current, state: known } = latest.current;
      const task = current.find((candidate) => candidate.id === taskId);
      if (!task || known[taskId]?.key === taskKey(task)) return;
      await read(taskId, taskKey(task));
    },
    [read],
  );

  /** Une écriture réussie : l'exécution est connue, la clé est périmée donc la tâche sera relue. */
  const changed = useCallback(
    async (outcome: Outcome<WorkflowRunView>, taskId: Id): Outcome<WorkflowRunView> => {
      const result = await outcome;
      if (result.ok) {
        setState((current) => recordRun(current, taskId, "écrit", result.value));
        latest.current.onChanged();
      }
      return result;
    },
    [],
  );

  const listWorkflows = useCallback(() => workflowApi.list(), [workflowApi]);

  const value = useMemo<WorkflowRuns>(
    () => ({
      runs: activeRuns(pruneRuns(state, tasks)),
      load,
      listWorkflows,
      launch: (taskId, workflowId) => changed(api.launch(taskId, workflowId), taskId),
      retry: (taskId) => changed(api.retry(taskId), taskId),
      stop: (taskId) => changed(api.stop(taskId), taskId),
    }),
    [state, tasks, load, listWorkflows, api, changed],
  );

  return <WorkflowRunsContext value={value}>{children}</WorkflowRunsContext>;
}

export function useWorkflowRuns(): WorkflowRuns {
  const value = useContext(WorkflowRunsContext);
  if (!value) throw new Error("useWorkflowRuns doit être utilisé sous <WorkflowRunsProvider>.");
  return value;
}
