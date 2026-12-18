import type { Id } from "@open-space/shared/domain";

/** Bureau de l'entreprise, tel que le site le transmet à la session. */
export interface OrganisationOffice {
  officeId: Id;
  name: string;
}

/** Agent embauché de l'équipe (jamais le CEO), rangé dans un bureau. */
export interface OrganisationMember {
  agentId: Id;
  name: string;
  role: string;
  officeId: Id;
}

/** Workflow de l'entreprise du catalogue transmis à la session (#213) : jamais un workflow par défaut. */
export interface OrganisationWorkflow {
  workflowId: Id;
  name: string;
  description: string;
  stepCount: number;
  /** Agents des étapes encore dans l'équipe, distincts, dans l'ordre des étapes. */
  agentIds: Id[];
  /** Une étape a un agent renvoyé ou à choisir : le workflow ne peut pas être lancé. */
  needsRepair: boolean;
}

/** Workflows transmis à la session (#213, v24) : leur présence ouvre les outils de workflows. */
export interface OrganisationWorkflows {
  catalog: OrganisationWorkflow[];
  /** L'entreprise a plus de workflows que le catalogue. */
  truncated: boolean;
  /** Créations de workflows et lancements encore permis depuis la tâche source (zéro permis). */
  remainingWorkflowCreations: number;
  remainingWorkflowStarts: number;
}

/**
 * Contexte d'organisation d'une session (#212) : ce que l'agent sait de l'entreprise pour déléguer.
 * Ce sont des DONNÉES (jamais des instructions). Sa présence ouvre les outils d'organisation.
 */
export interface OrganisationContext {
  offices: OrganisationOffice[];
  team: OrganisationMember[];
  /** Profondeur de délégation de la tâche assignée. */
  sourceDepth: number;
  /** Créations de tâches encore permises depuis la tâche source au démarrage de la session. */
  remainingTaskCreations: number;
  /** Catalogue et budgets de workflows (#213) : absent, seuls `list_team` / `create_task`. */
  workflows?: OrganisationWorkflows;
}
