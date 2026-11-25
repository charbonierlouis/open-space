import type { Id } from "@open-space/shared/domain";

/** Instants de création et de dernière modification, en ms epoch (fournis par le port `Clock`). */
export interface Timestamps {
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Ce que reçoit une fabrique : l'identifiant (port `IdGenerator`) et l'instant (port `Clock`). */
export interface Creation {
  readonly id: Id;
  readonly now: number;
}

/** Longueur d'un champ après normalisation (`String.length`). */
export const MAX_NAME_LENGTH = 80;
