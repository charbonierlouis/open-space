import type { Id } from "@open-space/shared/domain";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Clock, OrganisationUnitOfWork } from "./ports";
import { routineView, type RoutineView } from "./routine-view";

/** Requête : une routine, avec ses prochaines exécutions et son dernier résultat. */
export class GetRoutine {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(id: Id): Promise<Result<RoutineView, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const routine = await tx.routines.get(id);
      if (!routine) return notFound("Routine introuvable.");
      return ok(await routineView(tx, routine, this.clock.now()));
    });
  }
}
