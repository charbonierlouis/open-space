import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import type { Office } from "../domain/office";
import { err, ok, type Result } from "../domain/result";
import { modelChoiceToModel, type ModelChoice } from "../domain/model-choice";
import { ensureSeatAvailable } from "../domain/staffing";
import type { ToolAccess } from "../domain/tool-access";
import type { HireFromCatalogueFailure } from "./hire-from-catalogue";
import type { OrganisationApi } from "./organisation-api";

/** Ce que l'interface choisit pour la copie (#444). */
export interface AgentDuplicationChoices {
  readonly officeId: Id;
  readonly name: string;
  readonly color: string;
  /** Absent : le modèle de la source. */
  readonly model?: ModelChoice;
  /** Absent : l'accès de la source, réduit à ce que le bureau offre. */
  readonly toolAccess?: ToolAccess;
}

/** Échec d'une duplication : mêmes formes qu'un recrutement, sans profil inconnu. */
export type DuplicateAgentFailure = Exclude<
  HireFromCatalogueFailure,
  { readonly kind: "unknown_profile" }
>;

export interface DuplicateAgentFromBrowserInput {
  readonly sourceId: Id;
  readonly office: Office;
  /** Agents actuellement dans ce bureau (effectif). */
  readonly agents: readonly Agent[];
  readonly choices: AgentDuplicationChoices;
}

/**
 * Cas d'usage (navigateur) : dupliquer un agent dans un bureau (#444). Le bureau plein est filtré sans
 * aller-retour ; l'API reste l'autorité (source, droits, nom libre, outils).
 */
export class DuplicateAgentFromBrowser {
  constructor(private readonly api: OrganisationApi) {}

  async execute({
    sourceId,
    office,
    agents,
    choices,
  }: DuplicateAgentFromBrowserInput): Promise<Result<Agent, DuplicateAgentFailure>> {
    const seat = ensureSeatAvailable(office, agents.length);
    if (!seat.ok) {
      return err({ kind: "rejected", code: seat.error.code, message: seat.error.message });
    }
    const { officeId, name, color, model, toolAccess } = choices;
    const copied = await this.api.duplicateAgent(sourceId, {
      officeId,
      name,
      color,
      ...(model === undefined ? {} : { model: modelChoiceToModel(model) }),
      ...(toolAccess === undefined ? {} : { toolAccess }),
    });
    if (copied.ok) return ok(copied.value);
    const failure = copied.error;
    if (failure.kind === "unavailable") return err(failure);
    return err({
      kind: "rejected",
      code: failure.code,
      message: failure.message,
      ...(failure.field === undefined ? {} : { field: failure.field }),
    });
  }
}
