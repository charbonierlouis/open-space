import { createPairing, type Pairing } from "../domain/pairing";
import type { BridgeConnection } from "./bridge-connection";
import type { BridgeEndpoint, PairingStore } from "./ports";

/** Cas d'usage : se connecter au bridge avec un token et un port, et les mémoriser. */
export class ConnectToBridge {
  constructor(
    private readonly connection: BridgeConnection,
    private readonly store: PairingStore,
    private readonly endpoint: BridgeEndpoint,
  ) {}

  /** Renvoie l'appairage retenu, ou `null` (token vide, port invalide) sans rien faire. */
  execute(token: string, port: number): Pairing | null {
    const pairing = createPairing(token, port);
    if (!pairing) return null;
    this.connection.stop();
    this.store.save(pairing);
    this.connection.start(this.endpoint.urlFor(pairing.port), pairing.token);
    return pairing;
  }
}
