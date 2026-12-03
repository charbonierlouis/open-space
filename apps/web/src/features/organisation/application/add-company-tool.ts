import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { addTool, type ToolDraft, type ToolRef } from "../domain/tool";
import type { OrganisationTransaction, OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : ajouter un outil à l'entreprise (#116). Un outil nouveau n'arrive que dans les
 * bureaux et agents en `inherit` ; ceux en `explicit` gardent leur sélection. Le verrou des outils
 * sérialise les ajouts concurrents (unicité de l'identifiant, plafond).
 */
export class AddCompanyTool {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(draft: ToolDraft): Promise<Result<ToolRef, OrganisationError>> {
    return this.uow.run((tx) => this.executeIn(tx, draft));
  }

  /** Dans la transaction d'un appelant (cas d'usage composé, ex. l'application d'un modèle). */
  async executeIn(
    tx: OrganisationTransaction,
    draft: ToolDraft,
  ): Promise<Result<ToolRef, OrganisationError>> {
    await tx.tools.lockChanges();
    const added = addTool(await tx.tools.list(), draft);
    if (!added.ok) return added;
    await tx.tools.save(added.value);
    return ok(added.value);
  }
}
