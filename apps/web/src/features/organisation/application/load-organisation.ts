import type { Office } from "../domain/office";
import { err, ok, type Result } from "../domain/result";
import { groupAgentsByOffice, type Roster } from "../domain/roster";
import type { OrganisationApi } from "./organisation-api";

/** Ce que l'UI affiche : les bureaux et, pour chacun, ses agents. */
export interface OrganisationSnapshot {
  readonly offices: readonly Office[];
  readonly agentsByOffice: Roster;
}

export interface OrganisationUnavailable {
  readonly kind: "unavailable";
}

/** Cas d'usage (navigateur) : charger les bureaux et leurs agents. */
export class LoadOrganisation {
  constructor(private readonly api: OrganisationApi) {}

  async execute(): Promise<Result<OrganisationSnapshot, OrganisationUnavailable>> {
    const [offices, agents] = await Promise.all([this.api.listOffices(), this.api.listAgents()]);
    if (!offices.ok || !agents.ok) return err({ kind: "unavailable" });
    return ok({
      offices: offices.value,
      agentsByOffice: groupAgentsByOffice(offices.value, agents.value),
    });
  }
}
