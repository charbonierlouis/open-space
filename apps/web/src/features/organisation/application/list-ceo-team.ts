import { buildCeoTeam, type CeoTeamMember } from "../domain/ceo-team";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Clock, OrganisationUnitOfWork } from "./ports";

/**
 * Requête : l'équipe parmi laquelle le CEO choisit (#88), au format de `ceo.decide.team`. Le
 * navigateur la transmet au bridge, qui n'a pas accès au serveur.
 */
export class ListCeoTeam {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(): Promise<Result<CeoTeamMember[], OrganisationError>> {
    return this.uow.run(async (tx) => {
      const [agents, offices, tasks] = await Promise.all([
        tx.agents.list(),
        tx.offices.list(),
        tx.tasks.list(),
      ]);
      return ok(buildCeoTeam(agents, offices, tasks, this.clock.now()));
    });
  }
}
