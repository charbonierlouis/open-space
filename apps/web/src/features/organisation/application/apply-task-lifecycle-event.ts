import { selectDeliverables } from "../domain/deliverable";
import { hasProject } from "../domain/office";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { applyTaskLifecycleEvent, type TaskLifecycleEvent } from "../domain/task-lifecycle";
import { applyWorkflowEvent } from "../domain/workflow-engine";
import type { Task } from "../domain/task";
import type { Clock, IdGenerator, OrganisationTransaction, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/**
 * Cas d'usage : applique un événement relayé depuis le bridge, de façon idempotente. La tâche est
 * verrouillée : le second relais d'un même événement (autre onglet) est ignoré et n'écrit rien.
 * Une tâche confiée à un workflow actif (#73) passe par le moteur : la fin d'étape et la création de
 * la suivante sont écrites dans la même transaction, et seule la tentative en cours est acceptée.
 * Une tâche introuvable (supprimée) est ignorée aussi : le bridge rejoue ses fins à chaque connexion,
 * un refus ne doit pas bloquer la réconciliation du navigateur.
 * Les livrables d'une fin de tâche (#124) sont enregistrés dans la MÊME transaction, donc une seule
 * fois par tentative (un événement ignoré n'en écrit aucun) ; la liste du bridge n'est pas fiable.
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
      // Une tâche de groupe (#415) lit aussi l'agent de l'événement : il peut l'avoir gardée en cours.
      const needsAgent = event.type === "started" || known.groupId !== null;
      if (needsAgent) await tx.offices.getForUpdate(known.officeId);
      const agent = needsAgent ? await tx.agents.getForUpdate(event.agentId) : null;
      const task = await tx.tasks.getForUpdate(event.taskId);
      if (!task) return ok({ outcome: "ignored" });
      const run = await tx.workflowRuns.getActiveByTask(task.id);
      if (run) {
        const stepped = applyWorkflowEvent({
          task,
          run,
          event,
          // L'équipe ne sert qu'à choisir l'étape suivante, donc à une fin d'étape.
          agents: event.type === "completed" ? await tx.agents.list() : [],
          groups: event.type === "completed" ? await tx.agentGroups.list() : [],
          now: this.clock.now(),
        });
        if (!stepped.ok) return stepped;
        if (stepped.value.outcome === "ignored") return ok({ outcome: "ignored" });
        await tx.tasks.save(stepped.value.task);
        await tx.workflowRuns.save(stepped.value.run);
        for (const entry of stepped.value.entries) await recordActivity(tx, this.ids, entry);
        await this.recordDeliverables(tx, task, event);
        return ok({ outcome: "applied" });
      }
      const applied = applyTaskLifecycleEvent(task, event, this.clock.now(), agent);
      if (!applied.ok) return applied;
      if (applied.value.outcome === "ignored") return ok({ outcome: "ignored" });
      await tx.tasks.save(applied.value.task);
      await recordActivity(tx, this.ids, applied.value.entry);
      await this.recordDeliverables(tx, task, event);
      return ok({ outcome: "applied" });
    });
  }

  /**
   * Enregistre les livrables d'une fin de tâche appliquée. `task` est la tâche AVANT l'événement :
   * l'étape suivante d'un workflow peut déjà l'avoir confiée à un autre agent, dans un autre bureau.
   * Le dossier de travail est celui du bureau à cet instant : il fige le projet où lire les
   * fichiers (la tentative ne le garde pas ; le bureau ne change pas de projet tant qu'une tâche y
   * est engagée, donc c'est celui de la tentative). Sans projet, rien n'a pu être écrit.
   */
  private async recordDeliverables(
    tx: OrganisationTransaction,
    task: Task,
    event: TaskLifecycleEvent,
  ): Promise<void> {
    if (event.type !== "completed") return;
    const deliverables = selectDeliverables(event.deliverables);
    if (deliverables.length === 0) return;
    const office = await tx.offices.get(task.officeId);
    if (!office || !hasProject(office)) return;
    const now = this.clock.now();
    await tx.deliverables.saveAll(
      deliverables.map((deliverable) => ({
        ...deliverable,
        id: this.ids.newId(),
        taskId: task.id,
        agentId: event.agentId,
        officeId: office.id,
        workingDirectory: office.workingDirectory,
        createdAt: now,
      })),
    );
  }
}
