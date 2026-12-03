import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { applyTaskLifecycleEvent, type TaskLifecycleEvent } from "../domain/task-lifecycle";
import { applyWorkflowEvent } from "../domain/workflow-engine";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/**
 * Cas d'usage : applique un événement relayé depuis le bridge, de façon idempotente. La tâche est
 * verrouillée : le second relais d'un même événement (autre onglet) est ignoré et n'écrit rien.
 * Une tâche confiée à un workflow actif (#73) passe par le moteur : la fin d'étape et la création de
 * la suivante sont écrites dans la même transaction, et seule la tentative en cours est acceptée.
 * Une tâche introuvable (supprimée) est ignorée aussi : le bridge rejoue ses fins à chaque connexion,
 * un refus ne doit pas bloquer la réconciliation du navigateur.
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
      const known = await tx.tasks.get(event.taskId);
      // Tâche supprimée entre-temps (fin rejouée à chaque connexion) : rien à écrire, pas une erreur.
      if (!known) return ok({ outcome: "ignored" });
      // `started` verrouille dans l'ordre bureau, agent puis tâche (comme `AssignTask`) : le bureau
      // sérialise le démarrage avec `UpdateOffice` (changement de dossier de travail).
      if (event.type === "started") await tx.offices.getForUpdate(known.officeId);
      const agent = event.type === "started" ? await tx.agents.getForUpdate(event.agentId) : null;
      const task = await tx.tasks.getForUpdate(event.taskId);
      if (!task) return ok({ outcome: "ignored" });
      const run = await tx.workflowRuns.getActiveByTask(task.id);
      if (run) {
        const stepped = applyWorkflowEvent({
          task,
          run,
          event,
          // Les agents ne servent qu'à choisir l'étape suivante, donc à une fin d'étape.
          agents: event.type === "completed" ? await tx.agents.list() : [],
          now: this.clock.now(),
        });
        if (!stepped.ok) return stepped;
        if (stepped.value.outcome === "ignored") return ok({ outcome: "ignored" });
        await tx.tasks.save(stepped.value.task);
        await tx.workflowRuns.save(stepped.value.run);
        for (const entry of stepped.value.entries) await recordActivity(tx, this.ids, entry);
        return ok({ outcome: "applied" });
      }
      const applied = applyTaskLifecycleEvent(task, event, this.clock.now(), agent);
      if (!applied.ok) return applied;
      if (applied.value.outcome === "ignored") return ok({ outcome: "ignored" });
      await tx.tasks.save(applied.value.task);
      await recordActivity(tx, this.ids, applied.value.entry);
      return ok({ outcome: "applied" });
    });
  }
}
