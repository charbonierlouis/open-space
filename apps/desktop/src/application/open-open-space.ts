import { buildLinkUrl } from "../domain/link-url";
import type { LinkCodeOutcome } from "./bridge-supervisor";
import { errorMessage } from "./error-message";
import type { Logger } from "./ports/logger";
import type { SystemOpener } from "./ports/system-opener";

/** Source de codes de lien (le superviseur du bridge). */
export interface LinkCodeSource {
  issueLinkCode(): Promise<LinkCodeOutcome>;
}

/**
 * « Ouvrir Open Space » : l'app web (hébergée ou locale) dans le navigateur par défaut, déjà reliée
 * à cet ordinateur quand un code de lien est disponible (#80) ; sinon le site sans code (la saisie
 * manuelle du code du menu reste possible). Une URL qui contient un code n'est jamais journalisée.
 */
export class OpenOpenSpace {
  constructor(
    private readonly opener: SystemOpener,
    private readonly webUrl: string,
    private readonly logger: Logger,
    private readonly linkCodes: LinkCodeSource,
  ) {}

  async execute(): Promise<void> {
    // Jamais `file:` ni un autre schéma : seule une page web est ouverte.
    if (!/^https?:\/\//i.test(this.webUrl)) {
      this.logger.error(`URL d'Open Space refusée (http ou https attendu) : ${this.webUrl}`);
      return;
    }
    const link = await this.linkUrl();
    try {
      await this.opener.openExternal(link?.url ?? this.webUrl);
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
