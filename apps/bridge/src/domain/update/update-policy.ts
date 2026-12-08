import { BRIDGE_UPDATE_PROTOCOL_VERSION } from "@open-space/shared/domain";

export type UpdateInstallDecision =
  | { kind: "proceed" }
  /** Des agents travaillent et la mise à jour n'est pas forcée : rien n'est fait. */
  | { kind: "busy"; runningAgents: number };

/**
 * Règle de la mise à jour de l'assistant : redémarrer interrompt les agents. Sans `force`, des agents
 * en cours donnent `busy` (le site demande confirmation) ; avec `force`, on y va. Appliquée avant le
 * téléchargement et de nouveau avant l'installation (un agent a pu démarrer entre-temps).
 */
export function decideUpdateInstall(runningAgents: number, force: boolean): UpdateInstallDecision {
  return runningAgents > 0 && !force ? { kind: "busy", runningAgents } : { kind: "proceed" };
}

/** `bridge.update` n'existe que dans une session négociée à partir de sa version d'introduction. */
export function supportsBridgeUpdate(negotiatedProtocolVersion: number): boolean {
  return negotiatedProtocolVersion >= BRIDGE_UPDATE_PROTOCOL_VERSION;
}
