import type { Id } from "@open-space/shared/domain";
import { officeActivity } from "../domain/activity";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { ensureOfficeMayClose } from "../domain/staffing";
import { archiveCutoff } from "../domain/task";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";
import { removeLockedRoutine } from "./remove-routines";

/** Résultat d'une fermeture : les routines supprimées avec le bureau (à signaler). */
export interface Closure {
  readonly routinesDeleted: number;
}

/**
 * Cas d'usage : fermer un bureau vide (sans agent ni tâche dans la vue courante). Prend le verrou de création (comme
 * `OpenOffice`, même ordre : création, puis ligne du bureau) : sans lui, une fermeture concurrente
 * pourrait supprimer le voisin d'un bureau en cours d'ouverture entre la lecture des emplacements et
 * l'insertion. Le verrou de répartition passe avant (comme la matérialisation des routines).
 *
 * Ses groupes d'agents (#413), vides puisqu'il n'a plus d'agent, partent avec lui.
 *
 * Les tâches archivées (#449), que l'utilisateur ne voit plus et ne peut donc pas supprimer, ne
 * retiennent pas le bureau : elles et leurs livrables passent au bureau du CEO. Sans bureau du CEO
 * pour les accueillir, elles comptent comme les autres.
 *
 * Les routines rangées dans le bureau sont traitées ici, pas par le dépôt : celle d'un agent suit
 * le bureau ACTUEL de l'agent (le bureau figé à sa création peut être l'ancien : elle y est
 * rattachée et survit), les autres (workflow) sont supprimées, leurs tâches détachées.
 */
export class CloseOffice {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(officeId: Id): Promise<Result<Closure, OrganisationError>> {
    return this.uow.run(async (tx) => {
      await tx.tasks.lockDispatch();
      await tx.offices.lockCreation();
      const office = await tx.offices.getForUpdate(officeId);
      if (!office) return notFound("Bureau introuvable.");
      const now = this.clock.now();
      const ceoOffice = (await tx.offices.list()).find((other) => other.kind === "ceo");
      // Une seule tâche de la vue courante suffit à retenir le bureau.
      const retaining = ceoOffice
        ? (await tx.tasks.list({ officeId, completedSince: archiveCutoff(now), limit: 1 })).length
        : await tx.tasks.countByOffice(officeId);
      const closable = ensureOfficeMayClose(office, {
        agents: await tx.agents.countByOffice(officeId),
        tasks: retaining,
      });
      if (!closable.ok) return closable;
      if (ceoOffice) {
        await tx.tasks.moveToOffice(officeId, ceoOffice.id);
        await tx.deliverables.moveToOffice(officeId, ceoOffice.id);
      }
      let routinesDeleted = 0;
      for (const listed of await tx.routines.listByOffice(officeId)) {
        const routine = await tx.routines.getForUpdate(listed.id);
        if (!routine || routine.officeId !== officeId) continue;
        const agent =
          routine.assignee.kind === "agent" ? await tx.agents.get(routine.assignee.agentId) : null;
        if (agent?.officeId && agent.officeId !== officeId) {
          await tx.routines.save({ ...routine, officeId: agent.officeId, updatedAt: now });
        } else {
          await removeLockedRoutine(tx, routine.id);
          routinesDeleted += 1;
        }
      }
      await tx.offices.delete(officeId);
      await recordActivity(tx, this.ids, officeActivity("office.closed", office, now));
      return ok({ routinesDeleted });
    });
  }
}
