/**
 * Pause d'une tâche (#422) : la session de l'agent est arrêtée et sa place libérée ; à la reprise,
 * l'agent retrouve sa conversation avec ses droits du moment. L'agent reste pris par sa tâche.
 */

/** Pourquoi une mise en pause ou une reprise est refusée. Une tâche en pause le reste. */
export type TaskControlRejectionReason =
  /** L'ordinateur ne connaît plus cette tâche : ni en cours, ni en pause. */
  | "task_finished"
  /** La tâche est sous une autre tentative que celle visée. */
  | "attempt_mismatch"
  /** Reprise : la tâche travaille, ou sa mise en pause n'est pas terminée. */
  | "not_paused"
  /** Reprise : aucune place libre pour l'instant ; à redemander quand une place se libère. */
  | "capacity_reached"
  /** Reprise : la tâche en pause est celle d'un autre agent. */
  | "agent_mismatch"
  /** Reprise : le dossier du projet n'est plus celui de la session (projet changé, dossier disparu). */
  | "project_changed";
