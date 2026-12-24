import type { Id } from "@open-space/shared/domain";
import type { Agent, AgentUpdate } from "../domain/agent";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { runAtomically } from "./atomic";
import { MoveAgent } from "./move-agent";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { UpdateAgent } from "./update-agent";

export interface AgentRevision {
  /** Configuration à modifier (vide : aucune). */
  readonly changes: AgentUpdate;
  /** Absent : l'agent ne bouge pas ; `null` : l'agent quitte son bureau. */
  readonly officeId?: Id | null;
}

/**
 * Cas d'usage : modifier la configuration d'un agent ET le déplacer, dans une seule transaction
 * (le `PATCH /api/agents/:id` qui mélange les deux est atomique : un déplacement refusé n'applique
 * pas la configuration, une configuration invalide ne déplace pas). Verrous, pour un
 * déplacement : répartition, bureau cible, puis agent, comme `MoveAgent`.
 */
export class ReviseAgent {
  private readonly update: UpdateAgent;
  private readonly move: MoveAgent;

  constructor(
    private readonly uow: OrganisationUnitOfWork,
    ids: IdGenerator,
    clock: Clock,
  ) {
    this.update = new UpdateAgent(uow, ids, clock);
    this.move = new MoveAgent(uow, ids, clock);
  }

  execute(agentId: Id, revision: AgentRevision): Promise<Result<Agent, OrganisationError>> {
    return runAtomically(this.uow, async (tx) => {
      // Même ordre de verrous que `MoveAgent` : pas d'interblocage entre les deux.
      if (revision.officeId !== undefined) await tx.tasks.lockDispatch();
      if (revision.officeId) await tx.offices.getForUpdate(revision.officeId);
      let current: Result<Agent, OrganisationError> | null = null;
      if (Object.keys(revision.changes).length > 0) {
        current = await this.update.executeIn(tx, agentId, revision.changes);
        if (!current.ok) return current;
      }
      if (revision.officeId !== undefined) {
        return this.move.executeIn(tx, agentId, revision.officeId);
      }
      if (current) return current;
      const agent = await tx.agents.get(agentId);
      return agent ? ok(agent) : notFound("Agent introuvable.");
    });
  }
}
