import type { BridgeEvent } from "@open-space/shared/contracts";
import type { DomainEventPublisher } from "../../application/ports/domain-event-publisher";
import type { Logger } from "../../application/ports/logger";
import type { DomainEvent } from "../../domain/events";
import { toBridgeEvent } from "./event-mapper";

/**
 * Adapter du port `DomainEventPublisher` : traduit chaque événement de domaine en `BridgeEvent` et
 * le remet à `emit` (diffusion WebSocket, journal). Une erreur d'`emit` est journalisée, jamais
 * propagée : elle ne doit pas interrompre un cas d'usage.
 */
export class BridgeEventPublisher implements DomainEventPublisher {
  constructor(
    private readonly emit: (event: BridgeEvent) => void,
    private readonly logger: Logger,
  ) {}

  publish(event: DomainEvent): void {
    try {
      this.emit(toBridgeEvent(event));
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.logger.error(`Erreur lors de l'émission d'un événement : ${reason}`);
    }
  }
}
