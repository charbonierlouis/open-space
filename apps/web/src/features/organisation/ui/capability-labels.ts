import type { AgentCapability } from "@open-space/shared/domain";

/**
 * Libellés des capacités d'agent (#69), à l'infinitif : une seule table pour la boutique (« Jamais »),
 * la fiche d'un agent et le formulaire de création.
 */
export const CAPABILITY_LABELS: Readonly<Record<AgentCapability, string>> = {
  read: "Lire vos fichiers",
  edit: "Modifier vos fichiers",
  web: "Consulter des sites web",
  commands: "Lancer des commandes",
};
