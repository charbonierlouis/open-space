import { taskActivity, type ActivityDraft } from "./activity";
import type { Agent } from "./agent";
import { protectOfficeGuidelines } from "./agent-prompt";
import { toAssignedAgent, type TaskAssignment } from "./dispatch";
import type { OrganisationError } from "./errors";
import type { Office } from "./office";
import { ok, type Result } from "./result";
import { stepPrompt } from "./step-prompt";
import type { TaskProvenance, WorkflowProvenance } from "./task-prompt";
import { copyTool, type ToolRef } from "./tool";
import { MAX_TASK_FEEDBACK_LENGTH, releaseToGroup, validateUsage, type Task } from "./task";
import type { TaskLifecycleEvent } from "./task-lifecycle";
import { pauseTask } from "./task-pause";
import { askQuestion } from "./task-question";
import {
  TOO_MANY_LOOPS_MESSAGE,
  currentStep,
  currentStepSince,
  stepCompleted,
  stepFailed,
  stepHolder,
  stepRequeued,
  stepLaunched,
  stepUnavailable,
  type StepTeam,
  type WorkflowRun,
} from "./workflow-run";
import { addUsage, advanceWorkflowTask, finishWorkflowTask } from "./workflow-task";

// Moteur d'enchaînement (#73) : applique un événement du bridge à la tâche et à son exécution de
// workflow, de façon pure. Le cas d'usage charge, verrouille et écrit ; les règles sont ici.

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
 * Applique `started`, `completed`, `failed` ou `rejected` à l'étape en cours. `started` note le
 * démarrage et fait repartir la grâce de la réconciliation de cet instant (comme `startTask`) ; la
 * tâche, déjà « En cours », ne change pas de statut. Tout ce qui ne vise pas la tentative courante
 * (rejeu, fin tardive, autre agent) est ignoré sans effet. Seule une consommation invalide est
 * refusée. La consommation de chaque étape, échec compris, s'ajoute à celle de la tâche.
 */
export function applyWorkflowEvent(input: {
  task: Task;
  run: WorkflowRun;
  event: TaskLifecycleEvent;
  agents: StepTeam["agents"];
  groups?: StepTeam["groups"];
  now: number;
}): Result<WorkflowEventOutcome, OrganisationError> {
  const { task, run, event, agents, groups, now } = input;
  if (event.type === "started") {
    const launched = stepLaunched(run, event, now);
    if (!launched || task.attempt?.id !== event.attemptId) return ok(IGNORED);
    return ok({
      outcome: "applied",
      run: launched,
      task: { ...task, attempt: { id: event.attemptId, claimedAt: now }, updatedAt: now },
      entries: [],
    });
  }

  // Pause de l'utilisateur (#423) : l'étape garde sa tentative, seule la tâche est marquée en pause.
  if (event.type === "paused") {
    const paused = pauseTask(task, event, now);
    if (!paused.ok) return ok(IGNORED);
    return ok({
      outcome: "applied",
      run,
      task: paused.value,
      entries: [taskActivity("task.paused", task, now)],
    });
  }

  // Question de l'agent (#327) : l'étape retourne en attente (comme une limite d'utilisation), et la
  // question ouverte de la tâche empêche sa répartition jusqu'à la réponse.
  if (event.type === "question") {
    const requeued = stepRequeued(run, { attemptId: event.attemptId, agentId: event.agentId }, now);
    if (requeued.outcome === "ignored") return ok(IGNORED);
    const asked = askQuestion(task, event, now);
    if (!asked.ok) return asked.error.code === "invalid_transition" ? ok(IGNORED) : asked;
    return ok({
      outcome: "applied",
      run: requeued.run,
      task: asked.value,
      entries: [taskActivity("task.question", task, now, asked.value.pendingQuestion?.text)],
    });
  }

  if (event.type === "failed" || event.type === "rejected") {
    const spent = event.type === "failed" ? event.usage : null;
    const checked = validateUsage(spent);
    if (!checked.ok) return checked;
    // Limite d'utilisation (#15) : l'étape retourne en attente, le workflow n'est pas mis en pause.
    if (event.type === "failed" && event.reason === "usage_limit") {
      const requeued = stepRequeued(
        run,
        { attemptId: event.attemptId, agentId: event.agentId },
        now,
      );
      if (requeued.outcome === "ignored") return ok(IGNORED);
      return ok({
        outcome: "applied",
        run: requeued.run,
        // Une étape de groupe est rendue au groupe : un autre membre pourra la reprendre.
        task: {
          ...releaseToGroup(task),
          attempt: null,
          pausedAt: null,
          usage: addUsage(task.usage, checked.value),
          updatedAt: now,
        },
        entries: [],
      });
    }
    const failed = stepFailed(
      run,
      {
        attemptId: event.attemptId,
        agentId: event.agentId,
        message: event.message,
        invalidCommand: event.type === "rejected" && event.reason === "invalid_command",
      },
      now,
    );
    if (failed.outcome === "ignored") return ok(IGNORED);
    return ok({
      outcome: "applied",
      run: failed.run,
      task: {
        ...task,
        attempt: null,
        pausedAt: null,
        usage: addUsage(task.usage, checked.value),
        updatedAt: now,
      },
      entries: [taskActivity("workflow.paused", task, now, event.message)],
    });
  }

  const checkedUsage = validateUsage(event.usage);
  if (!checkedUsage.ok) return checkedUsage;
  const usage = { value: addUsage(task.usage, checkedUsage.value) };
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
        // Un contrôle pas bon dont la suite est « Terminer » : ses remarques restent à lire.
        feedback:
          next.history.at(-1)?.issue === "ko"
            ? (next.history.at(-1)?.verdict?.comment.slice(0, MAX_TASK_FEEDBACK_LENGTH) ?? null)
            : null,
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

  // Étape suivante : la tâche passe chez son agent ou son groupe, sinon pause (il a pu disparaître).
  const holder = stepHolder(next, { agents, groups });
  if (!holder.ok) {
    const message = holder.error.message;
    return ok({
      outcome: "applied",
      run: stepUnavailable(next, message, now),
      task: { ...task, attempt: null, pausedAt: null, usage: usage.value, updatedAt: now },
      entries: [taskActivity("workflow.paused", task, now, message)],
    });
  }
  return ok({
    outcome: "applied",
    run: next,
    task: { ...advanceWorkflowTask(task, holder.value, now), usage: usage.value },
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
  office: Pick<Office, "workingDirectory" | "guidelines">,
  attemptId: string,
  run: WorkflowRun,
  tools: readonly ToolRef[],
  provenance?: TaskProvenance,
  workflowProvenance?: readonly WorkflowProvenance[],
): TaskAssignment {
  const step = currentStep(run);
  return {
    taskId: task.id,
    attemptId,
    agent: toAssignedAgent(agent, office),
    workingDirectory: office.workingDirectory,
    prompt: protectOfficeGuidelines(
      stepPrompt({
        task,
        step,
        previousWork: run.lastWork,
        koComment: run.pendingKoComment,
        // Une question posée avant ce passage vient d'une autre étape (ou d'un tour précédent).
        resuming: (task.exchanges.at(-1)?.askedAt ?? -Infinity) >= currentStepSince(run),
        provenance,
        workflowProvenance,
      }),
      office.guidelines,
    ),
    stepKind: step.type,
    tools: tools.map(copyTool),
  };
}
