import type { ClaudeSignIn } from "../domain/claude-sign-in";
import type { BridgeStatus } from "../domain/connection-state";

export type PillTone = "connected" | "pending" | "offline" | "warning";

export interface ConnectionPill {
  label: string;
  /** Libellé court (mobile). */
  compactLabel: string;
  tone: PillTone;
}

/**
 * Pastille de l'en-tête : « Ordinateur relié » seulement quand le bridge est connecté, sauf si
 * Claude n'y est pas connecté (#163) : les tâches échoueraient, on le signale.
 */
export function connectionPill(
  status: BridgeStatus,
  claude: ClaudeSignIn = "unknown",
): ConnectionPill {
  switch (status) {
    case "connected":
      if (claude === "signed_out") {
        return { label: "Claude non connecté", compactLabel: "Claude déconnecté", tone: "warning" };
      }
      return { label: "Ordinateur relié", compactLabel: "Relié", tone: "connected" };
    case "connecting":
      return { label: "Connexion…", compactLabel: "Connexion…", tone: "pending" };
    default:
      return { label: "Ordinateur non relié", compactLabel: "Non relié", tone: "offline" };
  }
}
