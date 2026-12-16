import { connectorIdOfTool, type Id } from "@open-space/shared/domain";
import { alwaysAllow, type AlwaysAllowGrant, type Agent } from "../domain/agent";
import { invalid, notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { findNonConnector } from "./set-agent-permissions";
import type { Clock, OrganisationUnitOfWork } from "./ports";

export interface AlwaysAllowed {
  readonly agent: Agent;
  readonly grant: AlwaysAllowGrant;
}

/**
 * Cas d'usage « Toujours autoriser » (#207) : depuis l'outil d'une demande de permission, passe en
 * « Automatique » le droit concerné de l'agent (capacité, connecteur ou skill, voir `alwaysAllow` ; `skill` : nom de la skill d'un appel de `Skill`, #209). Pour un
 * outil de connecteur, le serveur doit être un connecteur de l'entreprise (ni plugin, ni navigateur).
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
      const connectorId = connectorIdOfTool(tool);
      if (connectorId !== undefined) {
        if (await findNonConnector(tx, [connectorId])) {
          return invalid("tool", "Ce serveur n'est pas un connecteur de l'entreprise.");
        }
      }
      await tx.agents.save(granted.value.agent);
      return ok(granted.value);
    });
  }
}
