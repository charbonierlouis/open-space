import type { DeliverableReadMode } from "@open-space/shared/domain";
import type { Result } from "../domain/result";

/**
 * Pourquoi un livrable n'a pas pu être lu ou révélé. Les sept premiers viennent de l'ordinateur
 * (bridge) ; `not_linked`, `timeout` et `corrupted` sont constatés ici (ordinateur non relié, aucune
 * réponse, contenu incohérent).
 */
export type DeliverableAccessReason =
  | "not_linked"
  | "timeout"
  | "corrupted"
  | "superseded"
  | "invalid_request"
  | "not_found"
  | "outside_project"
  | "sensitive"
  | "not_a_file"
  | "too_large"
  | "unreadable"
  | "reveal_unavailable"
  | "unsupported_import"
  | "compile_error";

export interface DeliverableAccessError {
  readonly reason: DeliverableAccessReason;
  /** Taille du fichier, quand elle est connue (`too_large`). */
  readonly bytes?: number;
  /** Spécificateur d'importation refusé (`unsupported_import`), texte brut borné. */
  readonly module?: string;
  /** Message d'erreur de compilation (`compile_error`), texte brut borné. */
  readonly message?: string;
}

/** Où se trouve le fichier : dossier de travail du projet et chemin relatif (le bridge est sans état). */
export interface DeliverableLocation {
  readonly workingDirectory: string;
  readonly path: string;
}

/** Options d'une lecture. */
export interface DeliverableReadOptions {
  /** `compiled` : le bridge compile le composant React (protocole 15) ; `raw` par défaut. */
  readonly mode?: DeliverableReadMode;
  /** Avancement de la réception (0 à 1), d'après les morceaux reçus sur le total. */
  readonly onProgress?: (fraction: number) => void;
}

/**
 * Port vers les fichiers de l'ordinateur (le bridge, derrière une couche anti-corruption). Le contenu
 * ne transite jamais par le serveur. Rien ne lève : un échec est une valeur.
 */
export interface DeliverableAccess {
  /** Contenu complet du fichier (au plus `MAX_DELIVERABLE_READ_BYTES`). */
  read(
    location: DeliverableLocation,
    options?: DeliverableReadOptions,
  ): Promise<Result<Uint8Array, DeliverableAccessError>>;
  /** Ouvre l'explorateur de fichiers sur ce livrable. */
  reveal(location: DeliverableLocation): Promise<Result<void, DeliverableAccessError>>;
}
