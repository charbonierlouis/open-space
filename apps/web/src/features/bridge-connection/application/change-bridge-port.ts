import { isValidPort } from "../domain/pairing";
import type { BridgeState } from "../domain/connection-state";
import type { BridgeConnection } from "./bridge-connection";
import type { BridgeEndpoint, PairingStore } from "./ports";

const RECONNECTABLE: ReadonlySet<BridgeState["status"]> = new Set([
  "connecting",
  "connected",
  "disconnected",
]);

/**
 * Cas d'usage : changer le port de l'assistant. Le port est retenu même sans code. La connexion
 * n'est rouverte (avec le même code) que si elle est active ou en cours (jamais après un refus) : après une déconnexion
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
    const url = this.endpoint.urlFor(port);
    // Le port réellement utilisé fait foi (le stockage peut être indisponible) ; sans connexion,
    // c'est le port enregistré qui sert de référence.
    const inUse = this.connection.activeUrl;
    const same =
      inUse !== null
        ? inUse === url
        : port === (this.store.load().port ?? this.endpoint.defaultPort());
    if (same) return port;
    this.store.savePort(port);
    // Un refus (« rejected ») n'a pas de boucle : le code refusé n'est pas renvoyé.
    if (RECONNECTABLE.has(this.connection.state.status)) this.connection.retarget(url);
    return port;
  }
}
