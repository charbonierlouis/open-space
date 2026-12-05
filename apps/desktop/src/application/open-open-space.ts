import { errorMessage } from "./error-message";
import type { Logger } from "./ports/logger";
import type { SystemOpener } from "./ports/system-opener";

/** « Ouvrir Open Space » : l'app web (hébergée ou locale) dans le navigateur par défaut. */
export class OpenOpenSpace {
  constructor(
    private readonly opener: SystemOpener,
    private readonly webUrl: string,
    private readonly logger: Logger,
  ) {}

  async execute(): Promise<void> {
    // Jamais `file:` ni un autre schéma : seule une page web est ouverte.
    if (!/^https?:\/\//i.test(this.webUrl)) {
      this.logger.error(`URL d'Open Space refusée (http ou https attendu) : ${this.webUrl}`);
      return;
    }
    try {
      await this.opener.openExternal(this.webUrl);
    } catch (error) {
      this.logger.error(`Impossible d'ouvrir Open Space : ${errorMessage(error)}`);
    }
  }
}
