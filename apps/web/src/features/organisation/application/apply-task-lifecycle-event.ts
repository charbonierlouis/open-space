import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { applyTaskLifecycleEvent, type TaskLifecycleEvent } from "../domain/task-lifecycle";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/**
 * Cas d'usage : applique un événement relayé depuis le bridge, de façon idempotente. La tâche est
 * verrouillée : le second relais d'un même événement (autre onglet) est ignoré et n'écrit rien.
 */
export class ApplyTaskLifecycleEvent {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(
    event: TaskLifecycleEvent,
  ): Promise<Result<{ outcome: "applied" | "ignored" }, OrganisationError>> {
    return this.uow.run(async (tx) => {
      if (!(await tx.tasks.get(event.taskId))) return notFound("Tâche introuvable.");
      // Verrous dans l'ordre agent puis tâche (comme `AssignTask`), l'agent seulement pour `started`.
      const agent = event.type === "started" ? await tx.agents.getForUpdate(event.agentId) : null;
      const task = await tx.tasks.getForUpdate(event.taskId);
      if (!task) return notFound("Tâche introuvable.");
      const applied = applyTaskLifecycleEvent(task, event, this.clock.now(), agent);
      if (!applied.ok) return applied;
      if (applied.value.outcome === "ignored") return ok({ outcome: "ignored" });
      await tx.tasks.save(applied.value.task);
      await recordActivity(tx, this.ids, applied.value.entry);
      return ok({ outcome: "applied" });
    });
  }
}
