import type { BridgeState, BridgeStatus } from "../domain/connection-state";

function rejectionAnnouncement(state: BridgeState): string {
  switch (state.rejection) {
    case "invalid_token":
    case "invalid_code":
      return "Code refusé";
    case "pairing_interrupted":
      return "Liaison perdue : code à recopier";
    case "too_many_attempts":
      return "Trop d'essais";
    case "protocol_mismatch":
      return "Versions différentes";
    default:
      return "Connexion refusée par l'assistant";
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

/** Texte annoncé et dernier statut vu (état de la région `aria-live`). */
export interface TrackedAnnouncement {
  readonly status: BridgeStatus;
  readonly text: string;
}

/**
 * Nouvel état de la région d'annonce après un changement d'état de connexion. Quand une nouvelle
 * tentative suit un refus, le texte est vidé : un second refus identique (« Code refusé »)
 * change alors le contenu de la région et est réannoncé. Les reconnexions automatiques gardent le
 * texte (« Ordinateur non relié » n'est pas répété en boucle).
 */
export function trackAnnouncement(
  tracked: TrackedAnnouncement,
  state: BridgeState,
): TrackedAnnouncement {
  if (tracked.status === state.status) return tracked;
  if (state.status === "connecting" && tracked.status === "rejected") {
    return { status: state.status, text: "" };
  }
  return {
    status: state.status,
    text: connectionAnnouncement(tracked.status, state) ?? tracked.text,
  };
}
