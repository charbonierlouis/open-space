import type { Office } from "../domain/office";
import { err, ok, type Result } from "../domain/result";
import { groupAgentsByOffice, type Roster } from "../domain/roster";
import type { TaskView } from "../domain/task";
import type { OrganisationApi } from "./organisation-api";

/** Ce que l'UI affiche : les bureaux, pour chacun ses agents, et les tâches. */
export interface OrganisationSnapshot {
  readonly offices: readonly Office[];
  readonly agentsByOffice: Roster;
  /** Toutes les tâches (le tableau les range par statut et par bureau). */
  readonly tasks: readonly TaskView[];
}

export interface OrganisationUnavailable {
  readonly kind: "unavailable";
}

/** Cas d'usage (navigateur) : charger les bureaux, leurs agents et les tâches. */
export class LoadOrganisation {
  constructor(private readonly api: OrganisationApi) {}

  async execute(): Promise<Result<OrganisationSnapshot, OrganisationUnavailable>> {
    const [offices, agents, tasks] = await Promise.all([
      this.api.listOffices(),
      this.api.listAgents(),
      this.api.listTasks(),
    ]);
    if (!offices.ok || !agents.ok || !tasks.ok) return err({ kind: "unavailable" });
    return ok({
      offices: offices.value,
      agentsByOffice: groupAgentsByOffice(offices.value, agents.value),
      tasks: tasks.value,
    });
  }
}
