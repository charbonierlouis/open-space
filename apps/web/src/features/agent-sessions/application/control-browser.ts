import type { Id } from "@open-space/shared/domain";
import type { SessionLink } from "./ports";

/**
 * Cas d'usage : l'utilisateur agit sur le navigateur d'un agent (« Arrêter », « Prendre la main »,
 * rendre la main). Chaque méthode renvoie `false` si l'ordinateur n'est pas relié.
 */
export class ControlBrowser {
  constructor(private readonly link: SessionLink) {}

  stop(agentId: Id): boolean {
    return this.link.send({ type: "StopBrowser", agentId });
  }

  takeOver(agentId: Id): boolean {
    return this.link.send({ type: "TakeOverBrowser", agentId });
  }

  resume(agentId: Id): boolean {
    return this.link.send({ type: "ResumeBrowser", agentId });
  }
}
