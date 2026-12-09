import type { Id } from "@open-space/shared/domain";
import type { BrowserFrame } from "../domain/session-events";
import type { SessionLink } from "./ports";

/**
 * Dernière image du navigateur de chaque agent. Hors du magasin du travail en direct : une image
 * arrive jusqu'à 8 fois par seconde et ne doit réveiller que la vue qui l'affiche (abonnement par
 * agent). Une image plus ancienne que la dernière est ignorée ; l'image est vidée à l'abandon du
 * flux, à la fermeture du navigateur et à la perte du lien.
 */
export class BrowserFrames {
  private readonly frames = new Map<Id, BrowserFrame>();
  private readonly listeners = new Map<Id, Set<() => void>>();

  constructor(private readonly link: SessionLink) {}

  start(): () => void {
    return this.link.subscribe((event) => {
      switch (event.type) {
        case "browser_frame": {
          const known = this.frames.get(event.agentId);
          if (known && event.frame.seq <= known.seq) return;
          this.frames.set(event.agentId, event.frame);
          this.notify(event.agentId);
          return;
        }
        case "browser_state":
          if (event.state === "idle") this.clear(event.agentId);
          return;
        case "unlinked":
          for (const agentId of [...this.frames.keys()]) this.clear(agentId);
          return;
        default:
          return;
      }
    });
  }

  /** Image courante ; la même référence tant qu'aucune nouvelle image n'arrive. */
  get(agentId: Id): BrowserFrame | null {
    return this.frames.get(agentId) ?? null;
  }

  subscribe(agentId: Id, listener: () => void): () => void {
    const set = this.listeners.get(agentId) ?? new Set();
    set.add(listener);
    this.listeners.set(agentId, set);
    return () => {
      set.delete(listener);
    };
  }

  clear(agentId: Id): void {
    if (this.frames.delete(agentId)) this.notify(agentId);
  }

  private notify(agentId: Id): void {
    for (const listener of [...(this.listeners.get(agentId) ?? [])]) listener();
  }
}
