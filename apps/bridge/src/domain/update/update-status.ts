import type { BridgeUpdateState } from "@open-space/shared/domain";

/** Avancement d'une mise à jour de l'assistant, tel que le domaine le décrit. */
export interface UpdateStatus {
  state: BridgeUpdateState;
  /** Avec `busy` : agents en cours. */
  runningAgents?: number;
  /** Avec `downloading` : entier de 0 à 100. */
  percent?: number;
  /** Avec `installing` : version qui va être installée. */
  version?: string;
}
