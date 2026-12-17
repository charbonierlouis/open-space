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
}
