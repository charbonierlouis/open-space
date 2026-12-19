import type { ClaudeSignIn } from "../domain/claude-sign-in";
import type { ClaudeLoginState } from "../application/start-claude-login";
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
  restarting = false,
  loginPhase: ClaudeLoginState["phase"] = "idle",
): ConnectionPill {
  // Redémarrage de l'assistant après une mise à jour (#155) : en cours, pas « non relié ».
  if (restarting) return { label: "Redémarrage…", compactLabel: "Redémarrage…", tone: "pending" };
  switch (status) {
    case "update_required":
      return { label: "Mise à jour nécessaire", compactLabel: "Mise à jour", tone: "warning" };
    case "connected":
      // Connexion lancée depuis le site (#216) : le terminal est ouvert, on attend la fin.
      if (loginPhase === "starting" || loginPhase === "waiting") {
        return {
          label: "Connexion à Claude…",
          compactLabel: "Connexion à Claude…",
          tone: "pending",
        };
      }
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
