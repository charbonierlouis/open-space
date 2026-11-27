import type { AliveSession } from "../domain/task";
import type { OrganisationApi } from "./organisation-api";
import type { SnapshotNotice } from "./task-execution";

/**
 * Cas d'usage : à la réception du snapshot de l'ordinateur, remet le serveur d'accord avec ce qui
 * s'est passé pendant une coupure. Dans l'ordre : relaie les fins rejouées, relaie un démarrage pour
 * chaque session en cours, déclare perdues les tâches que l'ordinateur ne connaît plus, puis
 * recharge la session. À exécuter dans la file série des relais.
 *
 * `alive` = sessions du snapshot + démarrages vus sur cette connexion depuis (`startedSince`, lu au
 * moment de réconcilier). Si un relais a échoué, on ne réconcilie pas : une tâche terminée dont la
 * fin n'est pas écrite serait déclarée perdue à tort.
 */
export class ReconcileTaskExecution {
  constructor(
    private readonly api: OrganisationApi,
    private readonly reload: () => Promise<void>,
  ) {}

  /** `true` si la réconciliation a eu lieu et abouti. */
  async execute(
    snapshot: SnapshotNotice,
    startedSince: () => readonly AliveSession[],
  ): Promise<boolean> {
    let relaysSucceeded = true;
    const relay = async (event: Parameters<OrganisationApi["relayLifecycleEvent"]>[0]) => {
      const relayed = await this.api.relayLifecycleEvent(event).catch(() => null);
      if (!relayed || !relayed.ok) relaysSucceeded = false;
    };
    for (const finished of snapshot.finished) await relay(finished);
    for (const session of snapshot.running) await relay({ type: "started", ...session });

    let reconciled = false;
    if (relaysSucceeded) {
      const alive = new Map<string, AliveSession>();
      for (const session of [...snapshot.running, ...startedSince()]) {
        alive.set(`${session.taskId}/${session.attemptId}`, {
          taskId: session.taskId,
          attemptId: session.attemptId,
        });
      }
      const result = await this.api.reconcile([...alive.values()]).catch(() => null);
      reconciled = result !== null && result.ok;
    }
    await this.reload();
    return reconciled;
  }
}
