import { decideUpdateRestart } from "../domain/app-update";
import { appUpdateCleared, appUpdateReady } from "../domain/shell-state";
import { errorMessage } from "./error-message";
import type { AppUpdater } from "./ports/app-updater";
import type { BridgeProcess } from "./ports/bridge-process";
import type { Logger } from "./ports/logger";
import type { Notifier } from "./ports/notifier";
import type { Scheduler } from "./ports/scheduler";
import type { ShellStore } from "./shell-store";

/** Première vérification des mises à jour, peu après le démarrage (#81) : le bridge passe d'abord. */
export const UPDATE_FIRST_CHECK_DELAY_MS = 60_000;
/** Vérifications suivantes (#81) : toutes les 4 heures. */
export const UPDATE_CHECK_INTERVAL_MS = 4 * 60 * 60_000;

export interface UpdateAppDeps {
  updater: AppUpdater;
  /** Renvoie la progression et le résultat à l'hôte du bridge. */
  bridge: Pick<BridgeProcess, "reportUpdateProgress" | "reportUpdatePrepared">;
  /** Arrêt propre du bridge, comme « Quitter » (sessions d'agents interrompues). */
  stopBridge: () => Promise<void>;
  /** Relance le bridge arrêté pour l'installation, si celle-ci échoue. */
  restartBridge: () => void;
  /** Nombre d'agents au travail (#81), `null` s'il est inconnu. */
  runningAgents: () => Promise<number | null>;
  /** État de la coque : la mise à jour prête y est notée (entrée du menu). */
  store: ShellStore;
  notifier: Notifier;
  scheduler: Scheduler;
  logger: Logger;
}

/**
 * Mises à jour de l'application :
 * - demandées par l'hôte du bridge (donc depuis le site, #155) : prépare (recherche, téléchargement,
 *   progression relayée) puis, sur ordre, arrête proprement le bridge et installe ;
 * - vérifiées par la coque elle-même (#81) : au démarrage puis périodiquement, téléchargées en
 *   arrière-plan, annoncées par le menu et une notification ; l'utilisateur choisit quand
 *   redémarrer, jamais pendant qu'un agent travaille.
 * N'installe que ce qui a été préparé, une seule fois ; ne plante jamais.
 */
export class UpdateApp {
  private preparing = false;
  private ready = false;
  private installing = false;
  private announced: string | null = null;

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
      // Le site pilote l'installation ; le menu la propose aussi. Sinon, plus rien à installer :
      // l'entrée « redémarrer » disparaît (elle serait inerte) et la vérification suivante repart.
      if (result.kind === "ready") this.markReady(result.version);
      else this.clearReady();
      bridge.reportUpdatePrepared(requestId, result);
    } catch (error) {
      logger.error(`Préparation de la mise à jour en échec : ${errorMessage(error)}`);
      this.clearReady();
      bridge.reportUpdatePrepared(requestId, { kind: "failed" });
    } finally {
      this.preparing = false;
    }
  }

  /** Vérification au démarrage puis toutes les 4 heures (#81). */
  startPeriodicChecks(): void {
    const { scheduler } = this.deps;
    const loop = (delayMs: number) => {
      scheduler.schedule(delayMs, () => {
        void this.checkInBackground().finally(() => loop(UPDATE_CHECK_INTERVAL_MS));
      });
    };
    loop(UPDATE_FIRST_CHECK_DELAY_MS);
  }

  /**
   * Redémarrage demandé depuis le menu (#81) : seulement si aucun agent ne travaille. Sinon
   * l'utilisateur est prévenu et la mise à jour reste prête pour un nouvel essai.
   */
  async restartToUpdate(): Promise<void> {
    if (!this.ready || this.installing) return;
    const decision = decideUpdateRestart(await this.deps.runningAgents());
    if (decision.kind === "wait") {
      const { runningAgents } = decision;
      this.deps.notifier.notify(
        "Mise à jour reportée",
        runningAgents === null
          ? "Impossible de vérifier que les agents ont terminé : réessayez dans un instant."
          : `${runningAgents} ${runningAgents > 1 ? "agents travaillent" : "agent travaille"} encore : redémarrez quand ${runningAgents > 1 ? "ils auront" : "il aura"} terminé.`,
      );
      return;
    }
    await this.install();
  }

  /**
   * Installation. Appelée directement pour `update-install` (site, #155) : la règle « pas pendant
   * qu'un agent travaille » y est déjà appliquée par le bridge (`decideUpdateInstall`, avant le
   * téléchargement et juste avant l'installation), qui ne l'envoie qu'après confirmation explicite
   * de l'utilisateur sur le site (`force`). Le menu, lui, passe par `restartToUpdate`.
   */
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

  /** Recherche et téléchargement en arrière-plan ; rien tant qu'une mise à jour est prête ou en cours. */
  private async checkInBackground(): Promise<void> {
    if (this.preparing || this.installing || this.ready) return;
    this.preparing = true;
    try {
      const result = await this.deps.updater.prepare(() => {});
      if (result.kind === "ready") {
        this.ready = true;
        this.markReady(result.version);
        this.announce(result.version);
      } else if (result.kind === "failed") {
        this.deps.logger.error("Recherche de mise à jour en échec.");
      }
    } catch (error) {
      this.deps.logger.error(`Recherche de mise à jour en échec : ${errorMessage(error)}`);
    } finally {
      this.preparing = false;
    }
  }

  private clearReady(): void {
    this.deps.store.update(appUpdateCleared);
  }

  private markReady(version: string): void {
    this.deps.store.update((state) => appUpdateReady(state, version));
  }

  /** Une notification par version téléchargée. */
  private announce(version: string): void {
    if (this.announced === version) return;
    this.announced = version;
    this.deps.logger.info(`Mise à jour ${version} téléchargée, prête à être installée.`);
    this.deps.notifier.notify(
      "Une mise à jour est prête — redémarrer",
      `Open Space ${version} est téléchargé. Choisissez « Une mise à jour est prête — redémarrer » dans le menu de l'icône pour l'installer.`,
    );
  }
}
