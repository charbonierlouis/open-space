import { PROTOCOL_VERSION, type AppCommand, type BridgeEvent } from "@open-space/shared/contracts";
import type { BridgeCommand } from "../domain/commands";
import type { ConnectionSignal } from "../domain/signals";

/** `BridgeCommand` (domaine) → `AppCommand` (DTO du protocole). */
export function toAppCommand(command: BridgeCommand): AppCommand {
  switch (command.type) {
    case "Authenticate":
      return { type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: command.token };
  }
}

/** `BridgeEvent` (DTO) → signal de connexion ; `null` pour les événements d'autres contextes. */
export function toConnectionSignal(event: BridgeEvent): ConnectionSignal | null {
  switch (event.type) {
    case "bridge.hello":
      return {
        type: "hello",
        protocolVersion: event.protocolVersion,
        bridgeVersion: event.bridgeVersion,
      };
    case "bridge.rejected":
      return { type: "rejected", reason: event.reason, protocolVersion: event.protocolVersion };
    case "bridge.heartbeat":
      return { type: "heartbeat" };
    default:
      return null;
  }
}
