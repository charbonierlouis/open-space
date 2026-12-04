import type { Id } from "@open-space/shared/domain";
import { notFound, type OrganisationError } from "../domain/errors";
import { hasProject, updateOffice, type Office, type OfficeChanges } from "../domain/office";
import { ok, type Result } from "../domain/result";
import { ensureNoTaskEngaged, ensureSeatsCoverHeadcount } from "../domain/staffing";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : modifier un bureau (les places ne descendent jamais sous l'effectif). Le dossier de
 * travail est figé tant qu'une tâche du bureau est engagée (`in_progress`, ou `todo` avec un agent
 * affecté : le web a pu l'envoyer au bridge avec l'ancien dossier). Le bureau est verrouillé en
 * premier, comme sur tous les chemins qui affectent ou démarrent une tâche (ordre bureau, agent,
 * tâche) : les transactions se sérialisent. Exception (#138) : un bureau sans projet n'a aucune tâche
 * partie au bridge (elles attendent le projet) ; choisir son dossier reste donc possible même avec des
 * tâches `todo` affectées. L'ambiance est modifiable ; l'emplacement ne l'est pas
 * (déplacer une pièce est hors périmètre : `OfficeChanges` n'a pas de `slot`).
 */
export class UpdateOffice {
  // `ids` n'est pas utilisé (pas de journal) : la signature reste celle des cas d'usage d'écriture.
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    _ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(officeId: Id, changes: OfficeChanges): Promise<Result<Office, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const office = await tx.offices.getForUpdate(officeId);
      if (!office) return notFound("Bureau introuvable.");
      const updated = updateOffice(office, changes, this.clock.now());
      if (!updated.ok) return updated;
      if (changes.seats !== undefined) {
        const headcount = await tx.agents.countByOffice(officeId);
        const covered = ensureSeatsCoverHeadcount(updated.value.seats, headcount);
        if (!covered.ok) return covered;
      }
      // Un bureau sans projet n'envoie rien au bridge (#138) : ses tâches ne figent pas le choix du projet.
      if (hasProject(office) && updated.value.workingDirectory !== office.workingDirectory) {
        const idle = ensureNoTaskEngaged(await tx.tasks.countEngagedByOffice(officeId));
        if (!idle.ok) return idle;
      }
      await tx.offices.save(updated.value);
      return ok(updated.value);
    });
  }
}
