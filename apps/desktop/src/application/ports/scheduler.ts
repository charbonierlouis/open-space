/** Minuteries : la couche application n'utilise jamais `setTimeout` directement. */
export interface Scheduler {
  /** Exécute `task` après `delayMs` ; renvoie l'annulation (idempotente). */
  schedule(delayMs: number, task: () => void): () => void;
}
