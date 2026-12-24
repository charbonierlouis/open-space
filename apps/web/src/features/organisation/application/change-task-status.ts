import type { Id } from "@open-space/shared/domain";
import { taskActivity, type ActivityKind } from "../domain/activity";
import { conflict, notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Agent } from "../domain/agent";
import { approveTask, resetTask, retryTask, reworkTask, type Task } from "../domain/task";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/** Actions de l'utilisateur sur le statut d'une tâche (`in_progress` n'est jamais posé à la main). */
export type TaskAction = "approve" | "rework" | "reset" | "retry";

type Transition = (
  task: Task,
  agent: Agent | null,
  now: number,
  feedback: string | undefined,
) => Result<Task, OrganisationError>;

const ACTIONS = {
  approve: { transition: (task, _agent, now) => approveTask(task, now), kind: "task.approved" },
  rework: {
    transition: (task, agent, now, feedback) => reworkTask(task, agent, now, feedback),
    kind: "task.reworked",
  },
  reset: { transition: (task, _agent, now) => resetTask(task, now), kind: "task.reset" },
  retry: { transition: (task, _agent, now) => retryTask(task, now), kind: "task.retried" },
} satisfies Record<TaskAction, { transition: Transition; kind: ActivityKind }>;

/**
 * Cas d'usage : valider, faire reprendre (avec un retour de relecture facultatif), remettre à faire
 * ou relancer une tâche (machine à états).
 */
export class ChangeTaskStatus {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  /** `feedback` : retour de relecture, pour `rework` seulement (ignoré par les autres actions). */
  execute(
    taskId: Id,
    action: TaskAction,
    feedback?: string,
  ): Promise<Result<Task, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const known = await tx.tasks.get(taskId);
      if (!known) return notFound("Tâche introuvable.");
      // `rework` relit l'agent : verrous dans l'ordre bureau, agent puis tâche (comme `AssignTask`),
      // pour qu'un déplacement concurrent de l'agent soit vu avant de réaffecter la tâche, et que
      // la tâche qui redevient « à faire avec agent » se sérialise avec le changement de dossier.
      const reworkAgentId = action === "rework" ? known.agentId : null;
      if (action === "rework") await tx.offices.getForUpdate(known.officeId);
      const agent = reworkAgentId !== null ? await tx.agents.getForUpdate(reworkAgentId) : null;
      const task = await tx.tasks.getForUpdate(taskId);
      if (!task) return notFound("Tâche introuvable.");
      // La tâche d'un workflow actif (#73) est pilotée par lui : « remettre à faire » la couperait de son
      // exécution (il faut « Arrêter le workflow »).
      if (action === "reset" && (await tx.workflowRuns.getActiveByTask(taskId))) {
        return conflict(
          "workflow_run_active",
          "Cette tâche suit un workflow : arrêtez le workflow pour la reprendre.",
        );
      }
      const now = this.clock.now();
      const { transition, kind } = ACTIONS[action];
      const changed = transition(task, agent, now, feedback);
      if (!changed.ok) return changed;
      await tx.tasks.save(changed.value);
      const released = task.agentId !== null && changed.value.agentId === null;
      const unassigned = released && changed.value.status === "backlog";
      const detail = unassigned
        ? "renvoyée dans le backlog : l'agent a changé de bureau"
        : undefined;
      // L'entrée décrit la tâche d'avant : en cas de désaffectation, ou de retour au groupe (#415), elle
      // garde l'agent qui l'avait (comme `AssignTask` pour `task.unassigned`).
      const subject = released ? task : changed.value;
      await recordActivity(tx, this.ids, taskActivity(kind, subject, now, detail));
      return ok(changed.value);
    });
  }
}
