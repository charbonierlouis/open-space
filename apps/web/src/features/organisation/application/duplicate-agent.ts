import type { Id } from "@open-space/shared/domain";
import { agentActivity } from "../domain/activity";
import { duplicateAgent, type Agent } from "../domain/agent";
import { ensureNameAvailable, reservedAgentNames } from "../domain/agent-name-proposal";
import { customProfileToRecruitment } from "../domain/custom-profile";
import { notFound, unknownReference, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { ensureSeatAvailable } from "../domain/staffing";
import { checkToolAccess, resolveToolIds, type ToolAccessDraft } from "../domain/tool-access";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/** Ce que le navigateur choisit (#444) : jamais de droits, le serveur les relit sur la source. */
export interface DuplicateAgentInput {
  readonly sourceId: Id;
  readonly officeId: Id;
  readonly name: string;
  readonly color: string;
  /** Absent : le modèle de la source. */
  readonly model?: string;
  /** Absent : l'accès de la source, réduit à ce que le bureau offre. */
  readonly toolAccess?: ToolAccessDraft;
}

/**
 * Cas d'usage : dupliquer un agent dans un bureau (#444), en une seule transaction, outils compris.
 * La source est relue côté serveur (ses réglages au moment de la validation) ; seuls le nom, la
 * couleur, le bureau, le modèle et l'accès aux outils viennent de la demande. Le nom doit être libre
 * dans toute l'entreprise (aucun suffixe ajouté). Ni la source, ni les tâches, routines ou étapes de
 * workflow ne sont écrites.
 *
 * Verrous : noms (deux duplications dans deux bureaux ne se voient pas sous le seul verrou de
 * bureau), puis outils, bureau et agent source.
 */
export class DuplicateAgent {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(input: DuplicateAgentInput): Promise<Result<Agent, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const chosen = input.toolAccess && checkToolAccess(input.toolAccess);
      if (chosen && !chosen.ok) return chosen;
      await tx.agents.lockNames();
      await tx.tools.lockChanges();
      const office = await tx.offices.getForUpdate(input.officeId);
      if (!office) return unknownReference("officeId", "Bureau introuvable.");
      const source = await tx.agents.getForUpdate(input.sourceId);
      if (!source) return notFound("Cet agent n'existe plus.");
      const now = this.clock.now();
      const companyToolIds = (await tx.tools.list()).map((tool) => tool.id);
      const copy = duplicateAgent(
        { id: this.ids.newId(), now },
        source,
        {
          name: input.name,
          color: input.color,
          ...(input.model === undefined ? {} : { model: input.model }),
          ...(chosen ? { toolAccess: chosen.value } : {}),
        },
        office,
        resolveToolIds(office.toolAccess, companyToolIds),
      );
      if (!copy.ok) return copy;
      const seat = ensureSeatAvailable(office, await tx.agents.countByOffice(office.id));
      if (!seat.ok) return seat;
      // Le catalogue intégré est déjà réservé par `reservedAgentNames`.
      const profiles = (await tx.customProfiles.list()).map(customProfileToRecruitment);
      const free = ensureNameAvailable(
        copy.value.name,
        reservedAgentNames(await tx.agents.list(), profiles),
      );
      if (!free.ok) return free;
      await tx.agents.save(copy.value);
      await recordActivity(tx, this.ids, agentActivity("agent.hired", copy.value, now));
      return ok(copy.value);
    });
  }
}
