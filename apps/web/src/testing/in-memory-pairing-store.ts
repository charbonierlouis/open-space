import type { Pairing, SavedPairing } from "@/features/bridge-connection/domain/pairing";
import type { PairingStore } from "@/features/bridge-connection/application/ports";

/** Stockage de l'appairage en mémoire. */
export class InMemoryPairingStore implements PairingStore {
  saved: SavedPairing;

  constructor(initial: SavedPairing = { token: "", port: null }) {
    this.saved = initial;
  }

  load(): SavedPairing {
    return this.saved;
  }

  save(pairing: Pairing): void {
    this.saved = { ...pairing };
  }

  savePort(port: number): void {
    this.saved = { ...this.saved, port };
  }

  forgetToken(): void {
    this.saved = { ...this.saved, token: "" };
  }
}
