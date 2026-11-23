import type { DomainEventPublisher } from "../application/ports/domain-event-publisher";
import type { DomainEvent } from "../domain/events";

/** Publieur en mémoire : conserve les événements de domaine dans l'ordre de publication. */
export class RecordingEventPublisher implements DomainEventPublisher {
  readonly events: DomainEvent[] = [];

  publish(event: DomainEvent): void {
    this.events.push(event);
  }

  /** Événements d'un type donné. */
  ofKind<K extends DomainEvent["kind"]>(kind: K): Array<Extract<DomainEvent, { kind: K }>> {
    return this.events.filter((e): e is Extract<DomainEvent, { kind: K }> => e.kind === kind);
  }

  /** Suite lisible : `TaskStarted`, `activity:thinking`, `TaskFailed:interrupted`… */
  labels(): string[] {
    return this.events.map((e) => {
      switch (e.kind) {
        case "AgentActivityChanged":
          return `activity:${e.activity}`;
        case "TaskFailed":
          return `TaskFailed:${e.reason}`;
        case "TaskRejected":
          return `TaskRejected:${e.reason}`;
        case "PermissionResolved":
          return `PermissionResolved:${e.outcome}`;
        default:
          return e.kind;
      }
    });
  }
}
