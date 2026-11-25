import type { Id } from "@open-space/shared/domain";
import { notFound, type OrganisationError } from "../domain/errors";
import { updateOffice, type Office, type OfficeDraft } from "../domain/office";
import { ok, type Result } from "../domain/result";
import { ensureNoTaskInProgress, ensureSeatsCoverHeadcount } from "../domain/staffing";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";

/** Cas d'usage : modifier un bureau (les places ne descendent jamais sous l'effectif). */
export class UpdateOffice {
  // `ids` n'est pas utilisé (pas de journal) : la signature reste celle des cas d'usage d'écriture.
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    _ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(officeId: Id, changes: Partial<OfficeDraft>): Promise<Result<Office, OrganisationError>> {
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
      if (updated.value.workingDirectory !== office.workingDirectory) {
        const running = await tx.tasks.list({ officeId, status: "in_progress", limit: 1 });
        const idle = ensureNoTaskInProgress(running.length);
        if (!idle.ok) return idle;
      }
      await tx.offices.save(updated.value);
      return ok(updated.value);
    });
  }
}
