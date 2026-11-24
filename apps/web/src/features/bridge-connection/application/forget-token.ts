import type { BridgeConnection } from "./bridge-connection";
import type { PairingStore } from "./ports";

/** Cas d'usage : se déconnecter et oublier le token enregistré (le port est conservé). */
export class ForgetToken {
  constructor(
    private readonly connection: BridgeConnection,
    private readonly store: PairingStore,
  ) {}

  execute(): void {
    this.connection.stop();
    this.store.forgetToken();
  }
}
