import type {
  ExecutionNotice,
  TaskExecutionLink,
} from "@/features/organisation/application/task-execution";
import type { TaskAssignment } from "@/features/organisation/domain/dispatch";

/** Lien en mémoire vers l'exécution des tâches : le test émet des notices et lit les lancements. */
export class FakeTaskExecutionLink implements TaskExecutionLink {
  readonly launched: TaskAssignment[] = [];
  /** `false` : l'ordinateur n'est pas relié, `launch` refuse. */
  linked = true;
  private readonly listeners = new Set<(notice: ExecutionNotice) => void>();

  subscribe(listener: (notice: ExecutionNotice) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  launch(assignment: TaskAssignment): boolean {
    if (!this.linked) return false;
    this.launched.push(assignment);
    return true;
  }

  emit(notice: ExecutionNotice): void {
    for (const listener of [...this.listeners]) listener(notice);
  }

  get listenerCount(): number {
    return this.listeners.size;
  }
}
