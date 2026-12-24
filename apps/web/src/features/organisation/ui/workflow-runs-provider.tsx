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
import type { Agent } from "../domain/agent";
import type { AgentGroup } from "../domain/agent-group";
import { err, ok, type Result } from "../domain/result";
import type { Workflow } from "../domain/workflow";
import { composeWorkflowRuns } from "./compose-workflow-runs";
import { composeAgentsReader, composeWorkflows } from "./compose-workflows";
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

/** Ce que le choix au lancement a besoin de savoir. */
export interface LaunchCatalogue {
  readonly workflows: readonly Workflow[];
  readonly agents: readonly Agent[];
  /** `null` : les groupes n'ont pas pu être lus ; le serveur vérifiera les étapes confiées à un groupe. */
  readonly groups: readonly AgentGroup[] | null;
}

/** Le suivi des workflows, pour le tableau, la boutique et le panneau de l'agent (#75). */
export interface WorkflowRuns {
  /** Les exécutions connues, par tâche (les tâches « En cours » sont lues d'office). */
  readonly runs: Readonly<Record<Id, WorkflowRunView>>;
  /** Lit l'exécution d'une tâche (à valider : à l'ouverture de son résultat). */
  load: (taskId: Id) => Promise<void>;
  /** Les workflows (par défaut et de l'entreprise) et les agents de l'entreprise, pour le choix au lancement. */
  loadCatalogue: () => Outcome<LaunchCatalogue>;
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
  const [agentsReader] = useState(composeAgentsReader);
  const [state, setState] = useState<RunsState>({});
  const inFlight = useRef(new Set<string>());
  // Rang des réponses : une lecture partie avant une autre (ou avant une écriture) ne l'écrase jamais.
  const sequence = useRef(0);
  const latest = useRef({ tasks, state, onChanged });
  useEffect(() => {
    latest.current = { tasks, state, onChanged };
  });

  const read = useCallback(
    async (taskId: Id, key: string) => {
      const flight = `${taskId}:${key}`;
      if (inFlight.current.has(flight)) return;
      inFlight.current.add(flight);
      const seq = ++sequence.current;
      try {
        const result = await api.get(taskId);
        // La réponse note l'exécution et oublie au passage les tâches supprimées.
        if (result.ok) {
          setState((current) =>
            pruneRuns(recordRun(current, taskId, key, result.value, seq), latest.current.tasks),
          );
        }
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
        const seq = ++sequence.current;
        setState((current) => recordRun(current, taskId, "écrit", result.value, seq));
        latest.current.onChanged();
      }
      return result;
    },
    [],
  );

  const loadCatalogue = useCallback(async (): Outcome<LaunchCatalogue> => {
    const [workflows, agents, groups] = await Promise.all([
      workflowApi.list(),
      agentsReader.listAgents(),
      agentsReader.listGroups(),
    ]);
    if (!workflows.ok) return workflows;
    // Les mêmes agents pour la carte de la boutique et le dialogue : sans eux, aucun verdict fiable.
    if (!agents.ok) return err({ kind: "unavailable" });
    return ok({
      workflows: workflows.value,
      agents: agents.value,
      groups: groups.ok ? groups.value : null,
    });
  }, [workflowApi, agentsReader]);

  const value = useMemo<WorkflowRuns>(
    () => ({
      runs: activeRuns(pruneRuns(state, tasks)),
      load,
      loadCatalogue,
      launch: (taskId, workflowId) => changed(api.launch(taskId, workflowId), taskId),
      retry: (taskId) => changed(api.retry(taskId), taskId),
      stop: (taskId) => changed(api.stop(taskId), taskId),
    }),
    [state, tasks, load, loadCatalogue, api, changed],
  );

  return <WorkflowRunsContext value={value}>{children}</WorkflowRunsContext>;
}

export function useWorkflowRuns(): WorkflowRuns {
  const value = useContext(WorkflowRunsContext);
  if (!value) throw new Error("useWorkflowRuns doit être utilisé sous <WorkflowRunsProvider>.");
  return value;
}
