import type { CustomProfile } from "./custom-profile";
import { findRecruitmentProfile } from "./recruitment-catalogue";

/**
 * Rôle générique d'une étape de workflow : un métier courant, sans choisir de profil précis de la
 * boutique (« Développeur » plutôt que front ou back). `profileIds` relie le rôle aux métiers du
 * catalogue qui peuvent le tenir (ordre de préférence) ; le moteur d'exécution (#73) y choisira un
 * agent de l'entreprise.
 */
export interface GenericWorkflowRole {
  readonly id: string;
  readonly label: string;
  readonly profileIds: readonly string[];
}

/** Les identifiants ne reprennent jamais celui d'un profil : un rôle désigne une seule chose. */
export const GENERIC_WORKFLOW_ROLES: readonly GenericWorkflowRole[] = [
  {
    id: "developer",
    label: "Développeur",
    profileIds: ["frontend-developer", "backend-developer"],
  },
  {
    id: "writer",
    label: "Rédacteur",
    profileIds: ["documentation-writer", "youtube-scriptwriter", "short-form-scriptwriter"],
  },
];

export const isGenericWorkflowRole = (role: string): boolean =>
  GENERIC_WORKFLOW_ROLES.some((generic) => generic.id === role);

/**
 * Un rôle d'étape est valide s'il est générique, s'il désigne un profil de la boutique ou un profil
 * personnel de l'entreprise (`custom`, déjà filtrés par entreprise).
 */
export function workflowRoleChecker(
  custom: readonly Pick<CustomProfile, "id">[],
): (role: string) => boolean {
  const customIds = new Set(custom.map((profile) => profile.id));
  return (role) =>
    isGenericWorkflowRole(role) ||
    findRecruitmentProfile(role) !== undefined ||
    customIds.has(role);
}
