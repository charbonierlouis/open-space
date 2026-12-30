/**
 * Message de l'utilisateur à un agent en tâche (#420) : une consigne ajoutée au travail en cours, que
 * l'agent lit entre deux actions, sans l'interrompre. Distinct de `agent.message` (texte de l'agent).
 */

/** Longueur maximale (en `String.length`, après rognage) d'un message ; au-delà il est refusé, jamais coupé. */
export const MAX_TASK_MESSAGE_LENGTH = 500;

/** Nombre maximal de messages transmis à une session et pas encore lus par l'agent. */
export const MAX_PENDING_TASK_MESSAGES = 5;

/** Forme de `messageId` (identifiant généré par l'app, un UUID côté web). */
export const TASK_MESSAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** Pourquoi un message n'a pas été transmis à l'agent. */
export type TaskMessageRejectionReason =
  /** La tâche n'a plus (ou pas encore) de session : l'agent ne lira plus rien. */
  | "task_finished"
  /** La tâche tourne sous une autre tentative que celle visée. */
  | "attempt_mismatch"
  /** `MAX_PENDING_TASK_MESSAGES` messages attendent déjà d'être lus. */
  | "too_many_pending";
