import type { Id } from "@open-space/shared/domain";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import {
  pauseRoutine,
  resumeRoutine,
  reviseRoutine,
  type Routine,
  type RoutineStatus,
} from "../domain/routine";
import type { CreateRoutineInput } from "./create-routine";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { resolveRoutineOffice } from "./routine-assignment";

/** Champs modifiables d'une routine, tous facultatifs ; `status` met en pause ou reprend. */
export type ReviseRoutineInput = Partial<CreateRoutineInput> & {
  readonly status?: RoutineStatus;
};

/**
 * Cas d'usage : modifier une routine, la mettre en pause ou la reprendre, dans une seule
 * transaction (la ligne est verrouillée : une matérialisation concurrente attend). Reprendre ne
 * rattrape pas les échéances passées pendant la pause.
 */
export class ReviseRoutine {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(id: Id, input: ReviseRoutineInput): Promise<Result<Routine, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const routine = await tx.routines.getForUpdate(id);
      if (!routine) return notFound("Routine introuvable.");
      const now = this.clock.now();
      const { status, officeId: requestedOffice, ...changes } = input;
      const assignee = changes.assignee ?? routine.assignee;
      let officeId: Id | undefined;
      if (changes.assignee !== undefined || requestedOffice !== undefined) {
        const resolved = await resolveRoutineOffice(
          tx,
          assignee,
          changes.assignee === undefined ? (requestedOffice ?? routine.officeId) : requestedOffice,
        );
        if (!resolved.ok) return resolved;
        officeId = resolved.value;
      }
      const revised = reviseRoutine(
        routine,
        officeId === undefined ? changes : { ...changes, officeId },
        now,
      );
      if (!revised.ok) return revised;
      let next = revised.value;
      if (status === "paused" && next.status === "active") next = pauseRoutine(next, now);
      if (status === "active" && next.status === "paused") next = resumeRoutine(next, now);
      await tx.routines.save(next);
      return ok(next);
    });
  }
}
