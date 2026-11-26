import { DEFAULT_BRIDGE_PORT } from "@open-space/shared/contracts";
import { isValidPort } from "../domain/pairing";

/** Réglages avancés : seul endroit où les mots techniques (« port », « code enregistré ») sont tolérés. */
export const ADVANCED_TEXT = {
  title: "Réglages avancés",
  portLabel: "Port de l'assistant",
  portHelp: `Par défaut ${DEFAULT_BRIDGE_PORT}. Ne le changez que si l'assistant écoute sur un autre port.`,
  applyPort: "Appliquer le port",
  forget: "Oublier le code enregistré",
  codeHelp:
    "Le code n'est gardé que dans cet onglet : à recoller dans chaque nouvel onglet et à chaque réouverture du navigateur (sauf restauration de session). Un script malveillant ne peut ainsi pas le récupérer durablement. Si le stockage de l'onglet est indisponible (navigation privée stricte, politique du navigateur), il n'est gardé que jusqu'au rechargement de la page.",
  originHelp:
    "Si l'assistant refuse cette adresse, ajoutez-la à la variable OPEN_SPACE_ALLOWED_ORIGINS de l'assistant.",
} as const;

/** Message d'erreur du champ port, `null` s'il est vide ou valide. */
export function portError(port: string): string | null {
  if (port === "") return null;
  return isValidPort(Number(port)) ? null : "Port invalide (1 à 65535).";
}
