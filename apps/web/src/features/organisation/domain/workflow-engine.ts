import type { TaskUsage } from "@open-space/shared/domain";
import { taskActivity, type ActivityDraft } from "./activity";
import type { Agent } from "./agent";
import type { TaskAssignment } from "./dispatch";
import type { OrganisationError } from "./errors";
import type { Office } from "./office";
import { ok, type Result } from "./result";
import { stepPrompt } from "./step-prompt";
import { MAX_TASK_FEEDBACK_LENGTH, validateUsage, type Task } from "./task";
import type { TaskLifecycleEvent } from "./task-lifecycle";
import {
  TOO_MANY_LOOPS_MESSAGE,
  agentOfStep,
  checkStepAgent,
  currentStep,
  stepCompleted,
  stepFailed,
  stepUnavailable,
  type WorkflowRun,
} from "./workflow-run";
import { advanceWorkflowTask, finishWorkflowTask } from "./workflow-task";

// Moteur d'enchaînement (#73) : applique un événement du bridge à la tâche et à son exécution de
// workflow, de façon pure. Le cas d'usage charge, verrouille et écrit ; les règles sont ici.

type AgentRef = Pick<Agent, "id" | "officeId" | "kind">;

export type WorkflowEventOutcome =
  | { readonly outcome: "ignored" }
  | {
      readonly outcome: "applied";
      readonly task: Task;
      readonly run: WorkflowRun;
      readonly entries: ActivityDraft[];
    };

const IGNORED = { outcome: "ignored" } as const;

/** Motif en retour de relecture : « trop de corrections » puis les dernières remarques du contrôle. */
function tooManyLoopsFeedback(run: WorkflowRun): string {
  const remarks = run.pendingKoComment;
  const text = remarks ? `${TOO_MANY_LOOPS_MESSAGE}\n\n${remarks}` : TOO_MANY_LOOPS_MESSAGE;
  return text.slice(0, MAX_TASK_FEEDBACK_LENGTH);
}

/**
 * Applique `completed`, `failed` ou `rejected` à l'étape en cours. `started` est ignoré : la
 * réservation de l'étape vaut démarrage. Tout ce qui ne vise pas la tentative courante (rejeu, fin
 * tardive, autre agent) est ignoré sans effet. Seule une consommation invalide est refusée.
 */
export function applyWorkflowEvent(input: {
  task: Task;
  run: WorkflowRun;
  event: TaskLifecycleEvent;
  agents: readonly AgentRef[];
  now: number;
}): Result<WorkflowEventOutcome, OrganisationError> {
  const { task, run, event, agents, now } = input;
  if (event.type === "started") return ok(IGNORED);

  if (event.type === "failed" || event.type === "rejected") {
    const failed = stepFailed(
      run,
      { attemptId: event.attemptId, agentId: event.agentId, message: event.message },
      now,
    );
    if (failed.outcome === "ignored") return ok(IGNORED);
    return ok({
      outcome: "applied",
      run: failed.run,
      task: { ...task, attempt: null, updatedAt: now },
      entries: [taskActivity("workflow.paused", task, now, event.message)],
    });
  }

  const usage = validateUsage(event.usage);
  if (!usage.ok) return usage;
  const done = stepCompleted(run, event, now);
  if (done.outcome === "ignored") return ok(IGNORED);
  const next = done.run;
  const { decision } = done;

  if (decision.kind === "finished") {
    const finished = finishWorkflowTask(
      task,
      {
        result: next.lastWork?.result ?? event.result,
        resultTruncated: next.lastWork?.truncated ?? event.resultTruncated,
        feedback: null,
        usage: usage.value,
      },
      now,
    );
    return ok({
      outcome: "applied",
      run: next,
      task: finished,
      entries: [taskActivity("workflow.completed", task, now)],
    });
  }

  if (decision.kind === "too_many_loops") {
    const stopped = finishWorkflowTask(
      task,
      {
        result: next.lastWork?.result ?? null,
        resultTruncated: next.lastWork?.truncated ?? false,
        feedback: tooManyLoopsFeedback(next),
        usage: usage.value,
      },
      now,
    );
    return ok({
      outcome: "applied",
      run: next,
      task: stopped,
      entries: [taskActivity("workflow.stopped", task, now, TOO_MANY_LOOPS_MESSAGE)],
    });
  }

  // Étape suivante : la tâche passe chez l'agent du rôle, sinon pause (l'agent a pu disparaître).
  const agent = checkStepAgent(
    agents.find((candidate) => candidate.id === agentOfStep(next, currentStep(next))),
    "assignments",
  );
  if (!agent.ok) {
    const message = agent.error.message;
    return ok({
      outcome: "applied",
      run: stepUnavailable(next, message, now),
      task: { ...task, attempt: null, usage: usage.value, updatedAt: now },
      entries: [taskActivity("workflow.paused", task, now, message)],
    });
  }
  return ok({
    outcome: "applied",
    run: next,
    task: { ...advanceWorkflowTask(task, agent.value, now), usage: usage.value as TaskUsage },
    entries: [],
  });
}

/**
 * Affectation envoyée au bridge pour l'étape en attente : le prompt est composé ici (tâche,
 * consignes de l'étape, dernier travail, remarques du KO), avec la sorte d'étape.
 */
export function stepAssignment(
  task: Task,
  agent: Agent,
  office: Pick<Office, "workingDirectory">,
  attemptId: string,
  run: WorkflowRun,
): TaskAssignment {
  const step = currentStep(run);
  return {
    taskId: task.id,
    attemptId,
    agent: {
      id: agent.id,
      name: agent.name,
      systemPrompt: agent.systemPrompt,
      allowedTools: [...agent.allowedTools],
      toolApproval: agent.toolApproval,
      model: agent.model,
    },
    workingDirectory: office.workingDirectory,
    prompt: stepPrompt({
      task,
      step,
      previousWork: run.lastWork,
      koComment: run.pendingKoComment,
    }),
    stepKind: step.type,
  };
}
