import { PROTOCOL_VERSION, type AppCommand, type BridgeEvent } from "@open-space/shared/contracts";
import type { BridgeCommand } from "../domain/commands";
import { isTokenTooLong } from "../domain/pairing";
import type { ConnectionSignal } from "../domain/signals";

/** `BridgeCommand` (domaine) → `AppCommand` (DTO du protocole). */
export function toAppCommand(command: BridgeCommand): AppCommand {
  switch (command.type) {
    case "Authenticate":
      return { type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: command.token };
    case "Pair":
      return { type: "app.pair", protocolVersion: PROTOCOL_VERSION, code: command.code };
    case "Forward":
      // Le message vient de la couche anti-corruption d'un autre contexte, qui a construit un DTO
      // du protocole ; `post` a déjà refusé `app.hello`.
      return command.message as unknown as AppCommand;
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
    case "bridge.paired":
      // Valeur non fiable : un token vide, non textuel ou trop long est ignoré (pas de signal).
      return typeof event.token === "string" && event.token !== "" && !isTokenTooLong(event.token)
        ? { type: "paired", token: event.token }
        : null;
    case "bridge.heartbeat":
      return { type: "heartbeat" };
    default:
      return null;
  }
}
