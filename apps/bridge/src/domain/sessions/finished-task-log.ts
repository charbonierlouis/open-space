import type { TaskCompleted, TaskFailed, TaskQuestionAsked } from "./events";

/** Fin de tâche conservée pour être rejouée à une connexion tardive. */
export type FinishedTask = TaskCompleted | TaskFailed | TaskQuestionAsked;

export interface FinishedTaskLogOptions {
  /** Horloge injectée : instant courant en millisecondes. */
  now: () => number;
  /** Nombre maximal d'entrées : les plus récentes sont gardées. */
  maxEntries: number;
  /** Durée de conservation d'une fin ; au-delà (strictement), elle est oubliée. */
  retentionMs: number;
}

/**
 * Journal en mémoire des fins de tâche récentes (réussies, en échec ou sur une question), borné en nombre et en durée.
 * Une app qui se reconnecte y retrouve ce qui s'est terminé pendant sa coupure. Ordre chronologique :
 * de la plus ancienne à la plus récente.
 */
export class FinishedTaskLog {
  private items: Array<{ at: number; event: FinishedTask }> = [];

  constructor(private readonly options: FinishedTaskLogOptions) {}

  record(event: FinishedTask): void {
    this.purge();
    this.items.push({ at: this.options.now(), event });
    if (this.items.length > this.options.maxEntries) {
      this.items = this.items.slice(this.items.length - this.options.maxEntries);
    }
  }

  /** Fins encore conservées (copie), de la plus ancienne à la plus récente. */
  entries(): FinishedTask[] {
    this.purge();
    return this.items.map((item) => item.event);
  }

  private purge(): void {
    const now = this.options.now();
    this.items = this.items.filter((item) => now - item.at <= this.options.retentionMs);
  }
}
