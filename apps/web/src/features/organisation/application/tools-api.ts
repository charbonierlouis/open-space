import type { Id } from "@open-space/shared/domain";
import type { Result } from "../domain/result";
import type { ToolDraft, ToolRef } from "../domain/tool";
import type { ToolAccess } from "../domain/tool-access";
import type { CompanyApiFailure } from "./company-api";

/**
 * Port sortant (#118) : le catalogue d'outils de l'entreprise et l'accès des bureaux et des agents
 * (`/api/company/tools`, `/api/offices/[id]/tools`, `/api/agents/[id]/tools`), vus du navigateur.
 * Aucun secret ne transite : un outil est une liste fermée de champs (`ToolRef`).
 */
export interface ToolsApi {
  /** Outils de l'entreprise, par identifiant. */
  list(): Promise<Result<ToolRef[], CompanyApiFailure>>;
  /** Ajoute un outil ; refus `invalid` (champ), `tool_exists`. */
  add(draft: ToolDraft): Promise<Result<ToolRef, CompanyApiFailure>>;
  /** Retire un outil de l'entreprise (et, en cascade, des bureaux et des agents). */
  remove(toolId: string): Promise<Result<void, CompanyApiFailure>>;
  /** Accès d'un bureau : `inherit` (tous) ou sélection explicite incluse dans celle de l'entreprise. */
  setOfficeAccess(officeId: Id, access: ToolAccess): Promise<Result<void, CompanyApiFailure>>;
  /** Accès d'un agent : `inherit` (tous ceux du bureau) ou sélection incluse dans celle du bureau. */
  setAgentAccess(agentId: Id, access: ToolAccess): Promise<Result<void, CompanyApiFailure>>;
}
