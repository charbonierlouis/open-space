import { createRoutine, type Routine, type RoutineDraft } from "../domain/routine";
import type { OrganisationError } from "../domain/errors";
import type { Result } from "../domain/result";
import type { Clock, IdGenerator, OrganisationTransaction, OrganisationUnitOfWork } from "./ports";
import { resolveRoutineOffice } from "./routine-assignment";

/** Saisie d'une routine : le bureau se déduit de l'agent ou du CEO ; seul un workflow l'exige. */
export type CreateRoutineInput = Omit<RoutineDraft, "officeId"> & {
  readonly officeId?: string;
};

/**
 * Crée la routine dans la transaction de l'appelant (brique partagée) : `CreateRoutine` en fait un
 * cas d'usage, `AcceptMessageProposal` l'enchaîne avec la décision de la proposition, tout ou rien.
 */
export async function createRoutineIn(
  tx: OrganisationTransaction,
  ids: IdGenerator,
  clock: Clock,
  input: CreateRoutineInput,
): Promise<Result<Routine, OrganisationError>> {
  const officeId = await resolveRoutineOffice(tx, input.assignee, input.officeId);
  if (!officeId.ok) return officeId;
  const created = createRoutine(
    { id: ids.newId(), now: clock.now() },
    { ...input, officeId: officeId.value },
  );
  if (!created.ok) return created;
  await tx.routines.save(created.value);
  return created;
}

/** Cas d'usage : créer une routine (planning, destinataire et fuseau validés ; prochaine échéance calculée). */
export class CreateRoutine {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(input: CreateRoutineInput): Promise<Result<Routine, OrganisationError>> {
    return this.uow.run((tx) => createRoutineIn(tx, this.ids, this.clock, input));
  }
}
