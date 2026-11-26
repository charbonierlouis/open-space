import { DEFAULT_BRIDGE_PORT } from "@open-space/shared/contracts";
import { isValidPort } from "../domain/pairing";
import type { BridgeState } from "../domain/connection-state";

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

function heartbeatAge(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 1) return "à l'instant";
  if (seconds < 60) return `il y a ${seconds} s`;
  return `il y a ${Math.floor(seconds / 60)} min`;
}

/**
 * Lignes de diagnostic des réglages avancés, en langage simple : version de l'assistant, versions
 * du protocole en cas de refus de version, dernier signe de vie. `now` et la version du protocole de
 * l'application sont fournis par l'appelant (le domaine n'a ni horloge ni contrats).
 */
export function diagnosticLines(
  state: BridgeState,
  now: number,
  appProtocolVersion: number,
): string[] {
  const lines: string[] = [];
  if (state.bridgeVersion) lines.push(`Version de l'assistant : ${state.bridgeVersion}`);
  if (state.rejection === "protocol_mismatch" && state.bridgeProtocolVersion !== null) {
    lines.push(
      `Versions du protocole : assistant ${state.bridgeProtocolVersion}, application ${appProtocolVersion}`,
    );
  }
  if (state.lastHeartbeat !== null) {
    lines.push(`Dernier signe de vie : ${heartbeatAge(now - state.lastHeartbeat)}`);
  }
  return lines;
}
