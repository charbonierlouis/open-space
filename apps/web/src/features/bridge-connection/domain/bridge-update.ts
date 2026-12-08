import type { BridgeUpdateState } from "@open-space/shared/domain";

/** Progression de la mise à jour de l'assistant demandée depuis le site. */
export type BridgeUpdateProgress =
  | { readonly phase: "idle" }
  /** Demande envoyée, pas encore de réponse. */
  | { readonly phase: "requesting"; readonly requestId: string }
  | { readonly phase: "checking"; readonly requestId: string }
  | { readonly phase: "downloading"; readonly requestId: string; readonly percent: number }
  /** Installation et redémarrage imminents : la connexion se ferme puis revient. */
  | { readonly phase: "installing"; readonly requestId: string; readonly version?: string }
  /** Des agents travaillent : rien n'est fait tant que l'utilisateur ne confirme pas. */
  | { readonly phase: "busy"; readonly requestId: string; readonly runningAgents: number }
  | { readonly phase: "up_to_date"; readonly requestId: string }
  | { readonly phase: "unsupported"; readonly requestId: string }
  | { readonly phase: "failed"; readonly requestId: string };

export const IDLE_UPDATE: BridgeUpdateProgress = { phase: "idle" };

/** Réponse du bridge, en termes du domaine (`bridge.update_status`). */
export interface UpdateStatus {
  readonly requestId: string;
  readonly state: BridgeUpdateState;
  readonly runningAgents?: number;
  readonly percent?: number;
  readonly version?: string;
}

export function beginUpdate(requestId: string): BridgeUpdateProgress {
  return { phase: "requesting", requestId };
}

/** Une demande est déjà en cours (ni repos, ni attente d'une confirmation, ni issue finale). */
export function isUpdateInFlight(progress: BridgeUpdateProgress): boolean {
  switch (progress.phase) {
    case "requesting":
    case "checking":
    case "downloading":
    case "installing":
      return true;
    default:
      return false;
  }
}

/** Effet d'une réponse du bridge ; une réponse à une autre demande (ou sans demande) est ignorée. */
export function applyUpdateStatus(
  progress: BridgeUpdateProgress,
  status: UpdateStatus,
): BridgeUpdateProgress {
  if (progress.phase === "idle" || progress.requestId !== status.requestId) return progress;
  const { requestId } = status;
  switch (status.state) {
    case "checking":
      return { phase: "checking", requestId };
    case "downloading":
      return { phase: "downloading", requestId, percent: status.percent ?? 0 };
    case "installing":
      return { phase: "installing", requestId, version: status.version };
    case "busy":
      return { phase: "busy", requestId, runningAgents: status.runningAgents ?? 0 };
    case "up_to_date":
    case "unsupported":
    case "failed":
      return { phase: status.state, requestId };
  }
}
