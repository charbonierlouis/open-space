import type { DomainEvent } from "../../domain/events";

/** Destination des événements de domaine (traduction en transport, diffusion, journal). */
export interface DomainEventPublisher {
  /** Ne doit jamais lever : une erreur de diffusion ne doit pas interrompre un cas d'usage. */
  publish(event: DomainEvent): void;
}
