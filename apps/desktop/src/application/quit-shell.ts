import { errorMessage } from "./error-message";
import type { BridgeSupervisor } from "./bridge-supervisor";
import type { AppQuitter } from "./ports/app-quitter";
import type { Logger } from "./ports/logger";

/** « Quitter » : arrêt propre des sessions d'agents (comme Ctrl+C), puis fin de l'application. */
export class QuitShell {
  private quitting: Promise<void> | null = null;

  constructor(
    private readonly supervisor: BridgeSupervisor,
    private readonly quitter: AppQuitter,
    private readonly logger: Logger,
  ) {}

  /** Idempotent : un second appel attend le premier. */
  execute(): Promise<void> {
    this.quitting ??= this.run();
    return this.quitting;
  }

  private async run(): Promise<void> {
    try {
      await this.supervisor.stop();
    } catch (error) {
      this.logger.error(`Arrêt du bridge en échec : ${errorMessage(error)}`);
    }
    this.quitter.exit();
  }
}
