import type { Id } from "@open-space/shared/domain";

/** Tâche soumise au CEO (traduite du DTO `ceo.decide.task` par l'interface). */
export interface CeoTask {
  id: Id;
  title: string;
  description: string;
}

/** Agent parmi lesquels le CEO choisit (reçu avec la demande : le bridge est sans état). */
export interface CeoTeamMember {
  agentId: Id;
  name: string;
  role: string;
  officeId: Id;
  officeName: string;
  /** Projet du bureau ; vide = aucun projet. */
  project: string;
  busy: boolean;
}

/** Demande de décision validée : ce que le CEO doit trancher. */
export interface CeoRequest {
  requestId: Id;
  task: CeoTask;
  team: readonly CeoTeamMember[];
  /** Identifiant de modèle ; vide = modèle par défaut du compte. */
  model: string;
}
