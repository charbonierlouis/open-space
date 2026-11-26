import type { Id } from "@open-space/shared/domain";
import { checkAgentChanges, type Agent, type AgentChangeErrors } from "../domain/agent";
import { err, ok, type Result } from "../domain/result";
import type { AgentRevisionRequest, OrganisationApi } from "./organisation-api";

/** Échec d'une action sur un agent : saisie invalide, refus de l'API, panne, ou données pas prêtes. */
export type AgentChangeFailure =
  | { readonly kind: "invalid"; readonly errors: AgentChangeErrors }
  | {
      readonly kind: "rejected";
      readonly code: string;
      readonly message: string;
      readonly field?: string;
    }
  | { readonly kind: "unavailable" }
  | { readonly kind: "not_ready" };

/**
 * Cas d'usage (navigateur) : modifier la fiche d'un agent (prénom, métier, couleur, façon de
 * travailler, consignes) et, au besoin, le déplacer, en **un seul appel** (`ReviseAgent` côté API est
 * atomique). Le domaine filtre la saisie avant l'envoi ; l'API reste l'autorité (agent disparu,
 * bureau plein, agent occupé).
 */
export class ReviseAgentFromBrowser {
  constructor(private readonly api: OrganisationApi) {}

  async execute(
    agentId: Id,
    { changes, officeId }: AgentRevisionRequest,
  ): Promise<Result<Agent, AgentChangeFailure>> {
    const checked = checkAgentChanges(changes, { moving: officeId !== undefined });
    if (!checked.ok) return err({ kind: "invalid", errors: checked.error });
    const revised = await this.api.reviseAgent(agentId, {
      changes: checked.value,
      ...(officeId === undefined ? {} : { officeId }),
    });
    if (revised.ok) return ok(revised.value);
    const failure = revised.error;
    if (failure.kind === "unavailable") return err(failure);
    return err({
      kind: "rejected",
      code: failure.code,
      message: failure.message,
      ...(failure.field === undefined ? {} : { field: failure.field }),
    });
  }
}
