import type { Id } from "@open-space/shared/domain";
import { alwaysAllow, type AlwaysAllowGrant, type Agent } from "../domain/agent";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Clock, OrganisationUnitOfWork } from "./ports";

export interface AlwaysAllowed {
  readonly agent: Agent;
  readonly grant: AlwaysAllowGrant;
}

/**
 * Cas d'usage « Toujours autoriser » (#207) : depuis l'outil d'une demande de permission, passe en
 * « Automatique » le droit concerné de l'agent (capacité ou skill, voir `alwaysAllow` ; `skill` : nom de la
 * skill d'un appel de `Skill`, #209). Un outil de connecteur Claude Code (#290) ne modifie PAS l'agent : le
 * droit ne vaut que pour la tâche en cours (le bridge le relève), rien n'est enregistré ici.
 * L'agent est lu sous verrou ; un refus n'écrit rien. La réponse `allow` à la demande reste l'affaire
 * du navigateur, une fois ce cas d'usage réussi.
 */
export class AlwaysAllowTool {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(
    agentId: Id,
    tool: string,
    skill?: string,
  ): Promise<Result<AlwaysAllowed, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const agent = await tx.agents.getForUpdate(agentId);
      if (!agent) return notFound("Agent introuvable.");
      const granted = alwaysAllow(
        agent,
        tool,
        skill === undefined ? undefined : { skill },
        this.clock.now(),
      );
      if (!granted.ok) return granted;
      if (granted.value.grant.kind !== "connector") await tx.agents.save(granted.value.agent);
      return ok(granted.value);
    });
  }
}
