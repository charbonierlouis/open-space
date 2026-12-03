import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { withoutTool, type ToolAccess } from "../domain/tool-access";
import type { Clock, OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : retirer un outil de l'entreprise (#116). Retirer un outil à un niveau le retire des
 * niveaux inférieurs : son identifiant disparaît des sélections `explicit` des bureaux et des agents,
 * dans la même transaction (les accès `inherit` suivent d'eux-mêmes). Verrous : outils, puis les
 * seules lignes modifiées (bureaux, puis agents).
 */
export class RemoveCompanyTool {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(toolId: string): Promise<Result<void, OrganisationError>> {
    return this.uow.run(async (tx) => {
      await tx.tools.lockChanges();
      if (!(await tx.tools.get(toolId))) return notFound("Outil introuvable.");
      const now = this.clock.now();
      await tx.tools.delete(toolId);
      for (const { id } of (await tx.offices.list()).filter((o) => selects(o.toolAccess, toolId))) {
        const office = await tx.offices.getForUpdate(id);
        if (!office) continue;
        const toolAccess = withoutTool(office.toolAccess, toolId);
        if (toolAccess !== office.toolAccess) {
          await tx.offices.save({ ...office, toolAccess, updatedAt: now });
        }
      }
      for (const { id } of (await tx.agents.list()).filter((a) => selects(a.toolAccess, toolId))) {
        const agent = await tx.agents.getForUpdate(id);
        if (!agent) continue;
        const toolAccess = withoutTool(agent.toolAccess, toolId);
        if (toolAccess !== agent.toolAccess) {
          await tx.agents.save({ ...agent, toolAccess, updatedAt: now });
        }
      }
      return ok(undefined);
    });
  }
}

/** Cet accès cite-t-il l'outil (sélection explicite) ? Seules ces lignes sont verrouillées et réécrites. */
const selects = (access: ToolAccess, toolId: string): boolean =>
  access.mode === "explicit" && access.toolIds.includes(toolId);
