import type { Id } from "@open-space/shared/domain";
import { notFound, type OrganisationError } from "../domain/errors";
import { setOfficeToolAccess, type Office } from "../domain/office";
import { ok, type Result } from "../domain/result";
import {
  checkToolAccess,
  narrowToolAccess,
  resolveToolIds,
  type ToolAccessDraft,
} from "../domain/tool-access";
import type { Clock, OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : définir l'accès d'un bureau aux outils (#116). La sélection `explicit` doit être
 * incluse dans les outils de l'entreprise (sinon refus explicite) ; la réduire retire les outils
 * perdus des agents `explicit` de CE bureau, dans la même transaction. Verrous : outils, bureau,
 * puis les agents réécrits (ordre bureau → agent des autres chemins).
 */
export class SetOfficeToolAccess {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(officeId: Id, draft: ToolAccessDraft): Promise<Result<Office, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const access = checkToolAccess(draft);
      if (!access.ok) return access;
      await tx.tools.lockChanges();
      const office = await tx.offices.getForUpdate(officeId);
      if (!office) return notFound("Bureau introuvable.");
      const companyIds = (await tx.tools.list()).map((tool) => tool.id);
      const now = this.clock.now();
      const updated = setOfficeToolAccess(office, access.value, companyIds, now);
      if (!updated.ok) return updated;
      await tx.offices.save(updated.value);
      const officeIds = resolveToolIds(updated.value.toolAccess, companyIds);
      for (const { id, toolAccess } of await tx.agents.list({ officeId })) {
        if (narrowToolAccess(toolAccess, officeIds) === toolAccess) continue;
        const agent = await tx.agents.getForUpdate(id);
        // Parti du bureau entre la lecture et le verrou (déplacement concurrent) : plus concerné.
        if (!agent || agent.officeId !== officeId) continue;
        const narrowed = narrowToolAccess(agent.toolAccess, officeIds);
        if (narrowed !== agent.toolAccess) {
          await tx.agents.save({ ...agent, toolAccess: narrowed, updatedAt: now });
        }
      }
      return ok(updated.value);
    });
  }
}
