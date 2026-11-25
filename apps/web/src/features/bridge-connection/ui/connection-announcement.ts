import type { BridgeState, BridgeStatus } from "../domain/connection-state";

function rejectionAnnouncement(state: BridgeState): string {
  switch (state.rejection) {
    case "invalid_token":
      return "Token invalide";
    case "protocol_mismatch":
      return "Versions incompatibles";
    default:
      return "Appairage refusé";
  }
}

/**
 * Annonce vocale d'un changement d'état de connexion (région `aria-live` de la pastille), ou `null`
 * quand il n'y a rien à dire : pas de changement, ou simple tentative de connexion (les
 * reconnexions automatiques répétées ne doivent pas être ré-annoncées en boucle).
 */
export function connectionAnnouncement(previous: BridgeStatus, state: BridgeState): string | null {
  if (state.status === previous) return null;
  switch (state.status) {
    case "connected":
      return "Ordinateur relié";
    case "disconnected":
    case "idle":
      return "Ordinateur non relié";
    case "rejected":
      return rejectionAnnouncement(state);
    case "connecting":
      return null;
  }
}
