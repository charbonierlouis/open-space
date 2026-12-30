import type { Id } from "@open-space/shared/domain";
import type { CompanyApiFailure } from "../application/company-api";
import type { WorkflowRunApi, WorkflowRunView } from "../application/workflow-run-api";
import { findDefaultWorkflow } from "../domain/default-workflows";
import type { AgentGroup } from "../domain/agent-group";
import type { OrganisationError } from "../domain/errors";
import { err, ok, type Result } from "../domain/result";
import type { Workflow } from "../domain/workflow";
import {
  isAwaitingDispatch,
  startWorkflowRun,
  STOPPED_BY_USER_MESSAGE,
  TOO_MANY_LOOPS_MESSAGE,
  type WorkflowRun,
} from "../domain/workflow-run";

const rejected = (error: OrganisationError): CompanyApiFailure => ({
  kind: "rejected",
  code: error.code,
  message: error.message,
  ...("field" in error ? { field: error.field } : {}),
});

const refused = (message: string): CompanyApiFailure =>
  rejected({ code: "invalid_transition", message });
const NOT_FOUND = rejected({
  code: "not_found",
  message: "Aucun workflow n'a été lancé sur cette tâche.",
});

const toView = (run: WorkflowRun): WorkflowRunView => ({
  id: run.id,
  taskId: run.taskId,
  workflowId: run.workflowId,
  status: run.status,
  stopReason: run.stopReason,
  stopMessage: run.stopReason === null ? null : STOP_MESSAGES[run.stopReason],
  pauseMessage: run.pauseMessage,
  currentStepId: run.currentStepId,
  awaitingDispatch: isAwaitingDispatch(run),
  launched: run.history.at(-1)?.launchedAt != null,
  current: true,
  loops: run.loops,
  maxLoops: run.maxLoops,
  steps: run.steps,
  history: run.history,
  startedByAgent: run.startedByAgent,
  createdAt: run.createdAt,
  updatedAt: run.updatedAt,
});

const STOP_MESSAGES = {
  too_many_loops: TOO_MANY_LOOPS_MESSAGE,
  user: STOPPED_BY_USER_MESSAGE,
} as const;

const isActive = (run: WorkflowRunView) => run.status === "running" || run.status === "paused";

/**
 * Faux en mémoire du port (tests et développement) : mêmes règles que le serveur (le lancement rejoue le
 * domaine ; relancer et arrêter suivent les mêmes refus). `workflows` : ceux que l'on peut lancer (les
 * workflows par défaut sont toujours connus, et refusés). `agentIds` : les agents installés dans un bureau.
 */
export class FakeWorkflowRunApi implements WorkflowRunApi {
  private readonly runs = new Map<Id, WorkflowRunView>();
  private counter = 0;

  constructor(
    private readonly options: {
      readonly workflows?: readonly Workflow[];
      readonly agentIds?: readonly string[];
      readonly groups?: readonly AgentGroup[];
      readonly failure?: CompanyApiFailure;
    } = {},
  ) {}

  /** Pose une exécution dans un état donné (par exemple en pause), partie d'une exécution en cours. */
  seed(taskId: Id, override: Partial<WorkflowRunView> = {}): WorkflowRunView {
    const first = (this.options.workflows ?? [])[0];
    const base: WorkflowRunView = {
      id: `run-${++this.counter}`,
      taskId,
      workflowId: first?.id ?? "workflow-1",
      status: "running",
      stopReason: null,
      stopMessage: null,
      pauseMessage: null,
      currentStepId: first?.startStepId ?? "write",
      awaitingDispatch: false,
      launched: true,
      current: true,
      loops: 0,
      maxLoops: first?.maxLoops ?? 3,
      steps: first?.steps ?? [],
      history: [],
      startedByAgent: null,
      createdAt: this.counter,
      updatedAt: this.counter,
      ...override,
    };
    this.runs.set(taskId, base);
    return base;
  }

  async launch(
    taskId: Id,
    workflowId: string,
  ): Promise<Result<WorkflowRunView, CompanyApiFailure>> {
    if (this.options.failure) return err(this.options.failure);
    const workflow =
      findDefaultWorkflow(workflowId) ??
      (this.options.workflows ?? []).find((candidate) => candidate.id === workflowId);
    if (!workflow) {
      return err(
        rejected({
          code: "unknown_reference",
          field: "workflowId",
          message: "Workflow introuvable.",
        }),
      );
    }
    const existing = this.runs.get(taskId);
    if (existing && isActive(existing)) {
      return err(
        rejected({
          code: "workflow_run_active",
          message: "Cette tâche a déjà un workflow en cours.",
        }),
      );
    }
    this.counter += 1;
    const started = startWorkflowRun(
      { id: `run-${this.counter}`, now: this.counter },
      {
        taskId,
        workflow,
        groups: this.options.groups ?? [],
        agents: (this.options.agentIds ?? ["agent-1"]).map((id) => ({
          id,
          kind: "hired" as const,
          officeId: "office-1",
        })),
      },
    );
    if (!started.ok) return err(rejected(started.error));
    const view = toView(started.value);
    this.runs.set(taskId, view);
    return ok(view);
  }

  async get(taskId: Id): Promise<Result<WorkflowRunView | null, CompanyApiFailure>> {
    if (this.options.failure) return err(this.options.failure);
    return ok(this.runs.get(taskId) ?? null);
  }

  async retry(taskId: Id): Promise<Result<WorkflowRunView, CompanyApiFailure>> {
    if (this.options.failure) return err(this.options.failure);
    const run = this.runs.get(taskId);
    if (!run) return err(NOT_FOUND);
    if (run.status !== "paused")
      return err(refused("Seul un workflow en pause peut être relancé."));
    return ok(this.save({ ...run, status: "running", awaitingDispatch: true, pauseMessage: null }));
  }

  async stop(taskId: Id): Promise<Result<WorkflowRunView, CompanyApiFailure>> {
    if (this.options.failure) return err(this.options.failure);
    const run = this.runs.get(taskId);
    if (!run) return err(NOT_FOUND);
    if (!isActive(run)) return err(refused("Ce workflow est déjà terminé."));
    if (run.status === "running" && !run.awaitingDispatch) {
      return err(refused("Une étape est en cours : attendez sa fin ou sa pause."));
    }
    return ok(
      this.save({
        ...run,
        status: "stopped",
        stopReason: "user",
        stopMessage: STOP_MESSAGES.user,
        awaitingDispatch: false,
        pauseMessage: null,
      }),
    );
  }

  private save(run: WorkflowRunView): WorkflowRunView {
    const saved = { ...run, updatedAt: ++this.counter };
    this.runs.set(run.taskId, saved);
    return saved;
  }
}
