import type { BridgeStatus } from "../domain/connection-state";

export type PillTone = "connected" | "pending" | "offline";

export interface ConnectionPill {
  label: string;
  /** Libellé court (mobile). */
  compactLabel: string;
  tone: PillTone;
}

/** Pastille de l'en-tête : « Ordinateur relié » seulement quand le bridge est connecté. */
export function connectionPill(status: BridgeStatus): ConnectionPill {
  switch (status) {
    case "connected":
      return { label: "Ordinateur relié", compactLabel: "Relié", tone: "connected" };
    case "connecting":
      return { label: "Connexion…", compactLabel: "Connexion…", tone: "pending" };
    default:
      return { label: "Ordinateur non relié", compactLabel: "Non relié", tone: "offline" };
  }
}
