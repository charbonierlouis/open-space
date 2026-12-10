import { createRoutine, type Routine, type RoutineDraft } from "../domain/routine";
import type { OrganisationError } from "../domain/errors";
import type { Result } from "../domain/result";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { resolveRoutineOffice } from "./routine-assignment";

/** Saisie d'une routine : le bureau se déduit de l'agent ou du CEO ; seul un workflow l'exige. */
export type CreateRoutineInput = Omit<RoutineDraft, "officeId"> & {
  readonly officeId?: string;
};

/** Cas d'usage : créer une routine (planning, destinataire et fuseau validés ; prochaine échéance calculée). */
export class CreateRoutine {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(input: CreateRoutineInput): Promise<Result<Routine, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const officeId = await resolveRoutineOffice(tx, input.assignee, input.officeId);
      if (!officeId.ok) return officeId;
      const created = createRoutine(
        { id: this.ids.newId(), now: this.clock.now() },
        { ...input, officeId: officeId.value },
      );
      if (!created.ok) return created;
      await tx.routines.save(created.value);
      return created;
    });
  }
}
