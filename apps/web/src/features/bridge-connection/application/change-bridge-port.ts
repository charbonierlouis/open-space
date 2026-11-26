import { isValidPort } from "../domain/pairing";
import type { BridgeConnection } from "./bridge-connection";
import type { BridgeEndpoint, PairingStore } from "./ports";

/**
 * Cas d'usage : changer le port de l'assistant. Le port est retenu même sans code. La connexion
 * n'est rouverte (avec le même code) que si elle est active ou en cours : après une déconnexion
 * volontaire (« idle »), le nouveau port attend la prochaine connexion. Même port : aucun effet.
 */
export class ChangeBridgePort {
  constructor(
    private readonly connection: BridgeConnection,
    private readonly store: PairingStore,
    private readonly endpoint: BridgeEndpoint,
  ) {}

  /** Renvoie le port retenu, ou `null` (port invalide) sans rien faire. */
  execute(port: number): number | null {
    if (!isValidPort(port)) return null;
    const current = this.store.load().port ?? this.endpoint.defaultPort();
    if (port === current) return port;
    this.store.savePort(port);
    if (this.connection.state.status !== "idle") {
      this.connection.retarget(this.endpoint.urlFor(port));
    }
    return port;
  }
}
