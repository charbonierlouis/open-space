import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Clock, OrganisationUnitOfWork } from "./ports";
import { routineView, type RoutineView } from "./routine-view";

/** Requête : les routines de l'entreprise (ordre de création), avec prochaines exécutions et dernier résultat. */
export class ListRoutines {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(): Promise<Result<RoutineView[], OrganisationError>> {
    return this.uow.run(async (tx) => {
      const now = this.clock.now();
      const views: RoutineView[] = [];
      for (const routine of await tx.routines.list()) {
        views.push(await routineView(tx, routine, now));
      }
      return ok(views);
    });
  }
}
