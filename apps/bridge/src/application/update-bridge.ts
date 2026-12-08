import type { LaunchMode } from "@open-space/shared/domain";
import { decideUpdateInstall } from "../domain/update/update-policy";
import type { UpdateStatus } from "../domain/update/update-status";
import { errorMessage } from "../domain/errors";
import type { BridgeUpdater } from "./ports/bridge-updater";
import type { Logger } from "./ports/logger";

export interface UpdateBridgeDeps {
  /** Absent : le bridge ne sait pas se mettre à jour (ligne de commande). */
  updater: BridgeUpdater | undefined;
  launchMode: LaunchMode;
  /** Agents en cours à l'instant de l'appel. */
  runningAgents: () => number;
  logger: Logger;
}

/**
 * Mise à jour de l'assistant demandée depuis le site : une seule à la fois (une seconde demande
 * reçoit l'état courant), règle `decideUpdateInstall` avant la préparation puis avant l'installation.
 * Les états sont rendus à `reply`, jamais diffusés.
 */
export class UpdateBridge {
  private current: UpdateStatus | null = null;

  constructor(private readonly deps: UpdateBridgeDeps) {}

  async execute(force: boolean, reply: (status: UpdateStatus) => void): Promise<void> {
    if (this.current) {
      reply(this.current);
      return;
    }
    const { updater, launchMode, logger } = this.deps;
    if (!updater || launchMode !== "desktop") {
      reply({ state: "unsupported" });
      return;
    }
    if (this.busy(force, reply)) return;
    const publish = (status: UpdateStatus): void => {
      this.current = status;
      reply(status);
    };
    publish({ state: "checking" });
    // Après `installing` réussi, l'état reste terminal : le processus va s'arrêter.
    let installed = false;
    try {
      const preparation = await updater.prepare((percent) => {
        if (Number.isFinite(percent)) {
          publish({
            state: "downloading",
            percent: Math.min(100, Math.max(0, Math.round(percent))),
          });
        }
      });
      if (preparation.kind === "up_to_date") {
        publish({ state: "up_to_date" });
      } else if (preparation.kind === "failed") {
        publish({ state: "failed" });
      } else if (!this.busy(force, publish)) {
        publish({ state: "installing", version: preparation.version });
        await updater.install();
        installed = true;
      }
    } catch (error) {
      logger.error(`Mise à jour de l'assistant en échec : ${errorMessage(error)}`);
      publish({ state: "failed" });
    } finally {
      if (!installed) this.current = null;
    }
  }

  /** Applique la règle ; si des agents travaillent, rend `busy` et renvoie `true`. */
  private busy(force: boolean, reply: (status: UpdateStatus) => void): boolean {
    const decision = decideUpdateInstall(this.deps.runningAgents(), force);
    if (decision.kind === "proceed") return false;
    reply({ state: "busy", runningAgents: decision.runningAgents });
    return true;
  }
}
