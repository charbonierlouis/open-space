import type { BridgeConnection } from "./bridge-connection";

/** Cas d'usage : se déconnecter volontairement (pas de reconnexion automatique). */
export class DisconnectFromBridge {
  constructor(private readonly connection: BridgeConnection) {}

  execute(): void {
    this.connection.stop();
  }
}
