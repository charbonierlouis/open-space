import type { BridgeState } from "../domain/connection-state";
import type { BridgeConnection } from "./bridge-connection";

/** Requête : observer l'état de la connexion au bridge (état courant et abonnement aux changements). */
export class ObserveBridgeConnection {
  constructor(private readonly connection: BridgeConnection) {}

  current(): BridgeState {
    return this.connection.state;
  }

  /** Notifie chaque changement d'état ; renvoie la fonction de désabonnement. */
  subscribe(listener: (state: BridgeState) => void): () => void {
    return this.connection.subscribe(listener);
  }
}
