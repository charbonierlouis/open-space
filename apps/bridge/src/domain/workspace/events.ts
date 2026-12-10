import type { Id } from "@open-space/shared/domain";

// Événements de domaine du contexte « Espace de travail » : réponses à la lecture et à la révélation
// d'un livrable (#124). Adressés à la connexion qui a demandé, jamais diffusés ni relayés.

/** Raison d'un refus d'accès à un livrable (jamais de chemin : aucune fuite sur le disque). */
export type DeliverableAccessFailureReason =
  | "invalid_request"
  | "not_found"
  | "outside_project"
  | "sensitive"
  | "not_a_file"
  | "too_large"
  | "unreadable"
  | "superseded"
  | "reveal_unavailable"
  /** Lecture compilée (#153) : importation hors de la liste admise. */
  | "unsupported_import"
  /** Lecture compilée (#153) : erreur de syntaxe, pas d'export par défaut, délai dépassé… */
  | "compile_error";

/** Un morceau du contenu d'un livrable (`data` : octets en base64, borné par le protocole). */
export interface DeliverableChunkSent {
  kind: "DeliverableChunkSent";
  requestId: Id;
  seq: number;
  total: number;
  /** Taille totale du fichier. */
  bytes: number;
  data: string;
}

/**
 * La lecture ou la révélation a échoué ; `bytes` : taille du fichier ou du bundle, pour `too_large`
 * seulement ; `module` : spécificateur refusé (`unsupported_import`) ; `message` : première erreur,
 * sans chemin (`compile_error`).
 */
export interface DeliverableAccessFailed {
  kind: "DeliverableAccessFailed";
  requestId: Id;
  reason: DeliverableAccessFailureReason;
  bytes?: number;
  module?: string;
  message?: string;
}

/** L'explorateur de fichiers a été ouvert sur le livrable. */
export interface DeliverableRevealed {
  kind: "DeliverableRevealed";
  requestId: Id;
}

export type WorkspaceEvent = DeliverableChunkSent | DeliverableAccessFailed | DeliverableRevealed;
