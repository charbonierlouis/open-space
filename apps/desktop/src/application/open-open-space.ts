import { buildLinkUrl } from "../domain/link-url";
import type { LinkCodeOutcome } from "./bridge-supervisor";
import { errorMessage } from "./error-message";
import type { Logger } from "./ports/logger";
import type { Scheduler } from "./ports/scheduler";
import type { SystemOpener } from "./ports/system-opener";

/** Source de codes de lien (le superviseur du bridge). */
export interface LinkCodeSource {
  issueLinkCode(): Promise<LinkCodeOutcome>;
}

/** Après une ouverture réussie, les clics suivants sont ignorés pendant 3 s (anti-rebond). */
const DEBOUNCE_MS = 3_000;

/**
 * « Ouvrir Open Space » : l'app web (hébergée ou locale) dans le navigateur par défaut, déjà reliée
 * à cet ordinateur quand un code de lien est disponible (#80) ; sinon le site sans code (la saisie
 * manuelle du code du menu reste possible). Une URL qui contient un code n'est jamais journalisée.
 *
 * Les appels rapprochés sont mutualisés : un appel pendant une ouverture en cours rend la même
 * promesse, et après une ouverture réussie les clics des 3 secondes suivantes sont ignorés. Sans cela,
 * chaque clic remplacerait le code de lien du précédent onglet, qui échangerait alors un code périmé
 * (un échec compté par le guichet : cinq clics suffiraient à le verrouiller).
 */
export class OpenOpenSpace {
  constructor(
    private readonly opener: SystemOpener,
    private readonly webUrl: string,
    private readonly logger: Logger,
    private readonly linkCodes: LinkCodeSource,
    private readonly scheduler: Scheduler,
  ) {}

  private inFlight: Promise<void> | null = null;
  private cooling = false;
  private opened = false;

  /** Open Space a-t-il été ouvert depuis le démarrage (l'accueil ne rouvre alors pas un second onglet) ? */
  hasOpened(): boolean {
    return this.opened;
  }

  execute(): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (this.cooling) return Promise.resolve();
    const run = this.open().finally(() => {
      this.inFlight = null;
    });
    this.inFlight = run;
    return run;
  }

  private async open(): Promise<void> {
    // Jamais `file:` ni un autre schéma : seule une page web est ouverte.
    if (!/^https?:\/\//i.test(this.webUrl)) {
      this.logger.error(`URL d'Open Space refusée (http ou https attendu) : ${this.webUrl}`);
      return;
    }
    const link = await this.linkUrl();
    try {
      await this.opener.openExternal(link?.url ?? this.webUrl);
      this.opened = true;
      this.cooling = true;
      this.scheduler.schedule(DEBOUNCE_MS, () => {
        this.cooling = false;
      });
    } catch (error) {
      // Le message d'erreur peut citer l'URL : elle (et son code) en est retirée avant de consigner.
      let message = errorMessage(error);
      if (link) message = message.replaceAll(link.url, "<lien>").replaceAll(link.code, "<code>");
      this.logger.error(`Impossible d'ouvrir Open Space : ${message}`);
    }
  }

  private async linkUrl(): Promise<{ url: string; code: string } | null> {
    let outcome: LinkCodeOutcome;
    try {
      outcome = await this.linkCodes.issueLinkCode();
    } catch {
      return null;
    }
    if (outcome.kind !== "issued") return null;
    const url = buildLinkUrl(this.webUrl, outcome.code, outcome.port);
    return url === null ? null : { url, code: outcome.code };
  }
}
