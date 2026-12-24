import type { Id } from "@open-space/shared/domain";
import { officeActivity } from "../domain/activity";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { ensureOfficeMayClose } from "../domain/staffing";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";
import { removeLockedRoutine } from "./remove-routines";

/** Résultat d'une fermeture : les routines supprimées avec le bureau (à signaler). */
export interface Closure {
  readonly routinesDeleted: number;
}

/**
 * Cas d'usage : fermer un bureau vide (sans agent ni tâche). Prend le verrou de création (comme
 * `OpenOffice`, même ordre : création, puis ligne du bureau) : sans lui, une fermeture concurrente
 * pourrait supprimer le voisin d'un bureau en cours d'ouverture entre la lecture des emplacements et
 * l'insertion. Le verrou de répartition passe avant (comme la matérialisation des routines).
 *
 * Ses groupes d'agents (#413), vides puisqu'il n'a plus d'agent, partent avec lui.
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
      const closable = ensureOfficeMayClose(office, {
        agents: await tx.agents.countByOffice(officeId),
        tasks: await tx.tasks.countByOffice(officeId),
      });
      if (!closable.ok) return closable;
      const now = this.clock.now();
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
