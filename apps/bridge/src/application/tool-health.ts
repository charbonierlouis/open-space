import type { ToolLinkStatus } from "@open-space/shared/domain";

/**
 * Dernier état de panne connu des outils reliés (`expired`, `unreachable`…), par clé du coffre :
 * alimenté par les sessions (statuts du moteur), repris par `tools.check`. En mémoire seulement.
 */
export class ToolHealth {
  private readonly states = new Map<string, ToolLinkStatus>();

  get(key: string): ToolLinkStatus | undefined {
    return this.states.get(key);
  }

  set(key: string, status: ToolLinkStatus): void {
    this.states.set(key, status);
  }

  clear(key: string): void {
    this.states.delete(key);
  }
}
