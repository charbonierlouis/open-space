import { errorMessage } from "./error-message";
import type { AppUpdater } from "./ports/app-updater";
import type { BridgeProcess } from "./ports/bridge-process";
import type { Logger } from "./ports/logger";

export interface UpdateAppDeps {
  updater: AppUpdater;
  /** Renvoie la progression et le résultat à l'hôte du bridge. */
  bridge: Pick<BridgeProcess, "reportUpdateProgress" | "reportUpdatePrepared">;
  /** Arrêt propre du bridge, comme « Quitter » (sessions d'agents interrompues). */
  stopBridge: () => Promise<void>;
  /** Relance le bridge arrêté pour l'installation, si celle-ci échoue. */
  restartBridge: () => void;
  logger: Logger;
}

/**
 * Mise à jour de l'application demandée par l'hôte du bridge (donc depuis le site) : prépare
 * (recherche, téléchargement, progression relayée) puis, sur ordre, arrête proprement le bridge et
 * installe. N'installe que ce qui a été préparé, une seule fois ; ne plante jamais.
 */
export class UpdateApp {
  private preparing = false;
  private ready = false;
  private installing = false;

  constructor(private readonly deps: UpdateAppDeps) {}

  async prepare(requestId: number): Promise<void> {
    const { updater, bridge, logger } = this.deps;
    // Installation en cours : aucune nouvelle recherche, l'hôte reçoit un échec.
    if (this.preparing || this.installing) {
      bridge.reportUpdatePrepared(requestId, { kind: "failed" });
      return;
    }
    this.preparing = true;
    this.ready = false;
    try {
      const result = await updater.prepare((percent) =>
        bridge.reportUpdateProgress(requestId, percent),
      );
      this.ready = result.kind === "ready";
      bridge.reportUpdatePrepared(requestId, result);
    } catch (error) {
      logger.error(`Préparation de la mise à jour en échec : ${errorMessage(error)}`);
      bridge.reportUpdatePrepared(requestId, { kind: "failed" });
    } finally {
      this.preparing = false;
    }
  }

  async install(): Promise<void> {
    if (!this.ready || this.installing) return;
    this.installing = true;
    const { updater, stopBridge, restartBridge, logger } = this.deps;
    try {
      await stopBridge();
    } catch (error) {
      // Comme « Quitter » : l'arrêt est tenté, l'application continue sa sortie.
      logger.error(`Arrêt du bridge en échec : ${errorMessage(error)}`);
    }
    try {
      updater.quitAndInstall();
    } catch (error) {
      logger.error(`Installation de la mise à jour en échec : ${errorMessage(error)}`);
      // Le bridge est arrêté : on le relance ; la mise à jour reste préparée pour un nouvel essai.
      this.installing = false;
      restartBridge();
    }
  }
}
