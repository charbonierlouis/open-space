import { PROTOCOL_VERSION } from "@open-space/shared/domain";
import { MAX_TOKEN_BYTES } from "../domain/pairing";
import type { BridgeState, BridgeStatus } from "../domain/connection-state";

export const LABELS: Record<BridgeStatus, string> = {
  idle: "Bridge déconnecté",
  connecting: "Bridge : connexion…",
  connected: "Bridge connecté",
  disconnected: "Bridge déconnecté",
  rejected: "Bridge : appairage refusé",
};

export const DOT: Record<BridgeStatus, string> = {
  idle: "bg-zinc-400",
  connecting: "bg-amber-500 animate-pulse",
  connected: "bg-emerald-500",
  disconnected: "bg-red-500",
  rejected: "bg-red-500",
};

export function rejectionMessage(state: BridgeState): string {
  switch (state.rejection) {
    case "protocol_mismatch":
      return `Versions incompatibles : l'app parle le protocole v${PROTOCOL_VERSION}, le bridge v${
        state.bridgeProtocolVersion ?? "?"
      }. Mettez à jour le bridge (ou l'app) puis reconnectez-vous.`;
    case "invalid_token":
      return "Token invalide. Recopiez le token affiché par le bridge dans son terminal, puis cliquez sur Connecter.";
    case "handshake_timeout":
      return "Le bridge n'a pas reçu l'identification à temps.";
    case "invalid_message":
      return "Le bridge a refusé un message illisible.";
    default:
      return "Appairage refusé par le bridge.";
  }
}

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString("fr-FR");
}

/** Ligne d'information sur le dernier battement reçu. */
export function heartbeatText(state: BridgeState): string {
  if (state.status !== "connected") return "Aucun battement reçu";
  return state.lastHeartbeat
    ? `Dernier battement reçu à ${formatTime(state.lastHeartbeat)}`
    : "En attente du premier battement…";
}

/** Indice Safari : ws:// depuis une page https est souvent bloqué ; utile après un échec. */
export function shouldShowSafariHint(
  state: BridgeState,
  isSafari: boolean,
  protocol: string | null,
): boolean {
  const failing = state.status === "disconnected" || state.status === "connecting";
  return isSafari && protocol === "https:" && state.attempt > 0 && failing;
}

/** Aide du champ token : `sessionStorage` est propre à chaque onglet. */
export const TOKEN_HELP =
  "Le token n'est gardé que dans cet onglet : à recoller dans chaque nouvel onglet et à chaque réouverture du navigateur (sauf restauration de session). Un script malveillant ne peut ainsi pas le récupérer durablement. Si le stockage de l'onglet est indisponible (navigation privée stricte, politique du navigateur), il n'est gardé que jusqu'au rechargement de la page.";

export function tokenTooLongMessage(): string {
  return `Token trop long (${MAX_TOKEN_BYTES} octets au maximum) : vérifiez que vous avez collé uniquement le token affiché par le bridge.`;
}
