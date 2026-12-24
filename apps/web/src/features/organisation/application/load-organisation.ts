import type { AgentGroup } from "../domain/agent-group";
import type { BreakRoom } from "../domain/break-room";
import type { Office } from "../domain/office";
import { err, ok, type Result } from "../domain/result";
import { groupAgentsByOffice, type Roster } from "../domain/roster";
import type { TaskView } from "../domain/task";
import type { OrganisationApi } from "./organisation-api";

/**
 * Les tâches d'un chargement. Leur lecture est indépendante : une panne ne dégrade que le tableau,
 * jamais les bureaux, les agents ni la scène. `truncated` : liste incomplète (plafond de pages).
 */
export type TasksSnapshot =
  | { readonly status: "ready"; readonly tasks: readonly TaskView[]; readonly truncated: boolean }
  | { readonly status: "unavailable" };

/** Les groupes d'agents d'un chargement (#414) : leur panne ne prive que des groupes. */
export type GroupsSnapshot =
  | { readonly status: "ready"; readonly groups: readonly AgentGroup[] }
  | { readonly status: "unavailable" };

/** Ce que l'UI affiche : les bureaux, pour chacun ses agents, et les tâches. */
export interface OrganisationSnapshot {
  readonly offices: readonly Office[];
  readonly agentsByOffice: Roster;
  /** Salle de pause (#250), `null` sans salle. Lue à part : sa panne ne prive pas des bureaux. */
  readonly breakRoom: BreakRoom | null | "unavailable";
  readonly groups: GroupsSnapshot;
  /** Toutes les tâches (le tableau les range par statut et par bureau), ou leur indisponibilité. */
  readonly tasks: TasksSnapshot;
}

export interface OrganisationUnavailable {
  readonly kind: "unavailable";
}

/** Cas d'usage (navigateur) : charger les bureaux, leurs agents et les tâches. */
export class LoadOrganisation {
  constructor(private readonly api: OrganisationApi) {}

  async execute(): Promise<Result<OrganisationSnapshot, OrganisationUnavailable>> {
    const [offices, agents, tasks, breakRoom, groups] = await Promise.all([
      this.api.listOffices(),
      this.api.listAgents(),
      this.api.listTasks(),
      this.api.getBreakRoom(),
      this.api.listGroups(),
    ]);
    if (!offices.ok || !agents.ok) return err({ kind: "unavailable" });
    return ok({
      offices: offices.value,
      agentsByOffice: groupAgentsByOffice(offices.value, agents.value),
      breakRoom: breakRoom.ok ? breakRoom.value : "unavailable",
      groups: groups.ok ? { status: "ready", groups: groups.value } : { status: "unavailable" },
      tasks: tasks.ok
        ? { status: "ready", tasks: tasks.value.tasks, truncated: tasks.value.truncated }
        : { status: "unavailable" },
    });
  }
}
