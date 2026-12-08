import type { Id } from "@open-space/shared/domain";
import type { SessionLink } from "./ports";

/**
 * Cas d'usage : ne regarder le navigateur d'un agent (`browser.watch`) que tant que sa vue est
 * visible. Une vue cachée (onglet caché, panneau fermé) se désabonne ; aucune demande n'est émise
 * pour une vue qui n'est pas visible. L'abonnement étant propre à la connexion, il est redemandé
 * après chaque reliaison (le bridge envoie un instantané à chaque connexion).
 */
export class WatchBrowserView {
  /** Vues visibles : celles dont le flux est voulu. */
  private readonly wanted = new Set<Id>();
  /** Agents pour lesquels `browser.watch` est parti sur la connexion courante. */
  private readonly watching = new Set<Id>();

  /** `onUnwatch` : appelé quand le flux d'un agent est abandonné (vider l'image affichée). */
  constructor(
    private readonly link: SessionLink,
    private readonly onUnwatch: (agentId: Id) => void = () => {},
  ) {}

  /** Écoute le lien pour réabonner après une reconnexion ; renvoie l'arrêt. */
  start(): () => void {
    return this.link.subscribe((event) => {
      if (event.type === "unlinked") this.watching.clear();
      else if (event.type === "snapshot") this.syncAll();
    });
  }

  setVisible(agentId: Id, visible: boolean): void {
    if (visible) this.wanted.add(agentId);
    else this.wanted.delete(agentId);
    this.sync(agentId);
  }

  private syncAll(): void {
    for (const agentId of this.wanted) this.sync(agentId);
  }

  private sync(agentId: Id): void {
    const wanted = this.wanted.has(agentId);
    const watching = this.watching.has(agentId);
    if (wanted && !watching) {
      if (this.link.send({ type: "WatchBrowser", agentId })) this.watching.add(agentId);
    } else if (!wanted && watching) {
      this.watching.delete(agentId);
      this.link.send({ type: "UnwatchBrowser", agentId });
      this.onUnwatch(agentId);
    }
  }
}
