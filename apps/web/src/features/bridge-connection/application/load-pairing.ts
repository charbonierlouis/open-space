import type { Pairing } from "../domain/pairing";
import type { BridgeEndpoint, PairingStore } from "./ports";

/** Cas d'usage : retrouver l'appairage enregistré (port par défaut si aucun n'est enregistré). */
export class LoadPairing {
  constructor(
    private readonly store: PairingStore,
    private readonly endpoint: BridgeEndpoint,
  ) {}

  execute(): Pairing {
    const saved = this.store.load();
    return { token: saved.token, port: saved.port ?? this.endpoint.defaultPort() };
  }
}
