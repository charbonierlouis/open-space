import type { SessionLink } from "@/features/agent-sessions/application/ports";
import type { SessionCommand } from "@/features/agent-sessions/domain/session-commands";
import type { SessionEvent } from "@/features/agent-sessions/domain/session-events";

/** Lien en mémoire vers les sessions : le test émet des événements et lit les commandes envoyées. */
export class FakeSessionLink implements SessionLink {
  readonly sent: SessionCommand[] = [];
  /** `false` : l'ordinateur n'est pas relié, `send` refuse. */
  linked = true;
  private readonly listeners = new Set<(event: SessionEvent) => void>();

  subscribe(listener: (event: SessionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  send(command: SessionCommand): boolean {
    if (!this.linked) return false;
    this.sent.push(command);
    return true;
  }

  emit(event: SessionEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }

  get listenerCount(): number {
    return this.listeners.size;
  }
}
