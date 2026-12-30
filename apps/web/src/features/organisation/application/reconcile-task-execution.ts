import type { AliveSession, ReportedSession } from "../domain/task";
import type { OrganisationApi } from "./organisation-api";
import type { RelayTaskLifecycle } from "./relay-task-lifecycle";
import {
  MAX_DISPATCH_CAPACITY,
  MAX_REPORTED_SESSIONS,
  type SnapshotNotice,
} from "./task-execution";

/**
 * Cas d'usage : à la réception du snapshot de l'ordinateur, remet le serveur d'accord avec ce qui
 * s'est passé pendant une coupure. Dans l'ordre : relaie les fins rejouées, relaie un démarrage pour
 * chaque session en cours, déclare perdues les tâches que l'ordinateur ne connaît plus, puis
 * recharge la session. À exécuter dans la file série des relais.
 *
 * `alive` = sessions du snapshot + démarrages vus sur cette connexion depuis (`startedSince`, lu au
 * moment de réconcilier), dédoublonnées par tâche et plafonnées à `MAX_DISPATCH_CAPACITY` (limite du
 * serveur), les sessions du snapshot d'abord. Si un relais n'a pas pu être écrit (arrêt), on ne réconcilie pas : une tâche terminée dont la
 * fin n'est pas écrite serait déclarée perdue à tort. Les tâches en pause (#423) sont rapportées comme
 * telles, en plus : elles ne sont pas perdues, et le serveur s'aligne sur l'ordinateur.
 */
export class ReconcileTaskExecution {
  constructor(
    private readonly api: OrganisationApi,
    private readonly reload: () => Promise<void>,
    private readonly relay: Pick<RelayTaskLifecycle, "deliver">,
  ) {}

  /** `true` si la réconciliation a eu lieu et abouti. */
  async execute(
    snapshot: SnapshotNotice,
    startedSince: () => readonly AliveSession[],
  ): Promise<boolean> {
    let relaysSucceeded = true;
    // Remise avec rejeu : seul l'arrêt (`failed`) laisse un relais non écrit. Un refus définitif
    // (tâche supprimée, 4xx) est ignoré et ne bloque pas la réconciliation.
    const relay = async (event: Parameters<RelayTaskLifecycle["deliver"]>[0]) => {
      if ((await this.relay.deliver(event)) === "failed") relaysSucceeded = false;
    };
    for (const finished of snapshot.finished) await relay(finished);
    for (const session of snapshot.running) await relay({ type: "started", ...session });

    let reconciled = false;
    if (relaysSucceeded) {
      // Une session par tâche, celles du snapshot d'abord, plafonnée comme le serveur l'accepte.
      const alive = new Map<string, ReportedSession>();
      for (const session of [...snapshot.running, ...startedSince()]) {
        if (alive.size >= MAX_DISPATCH_CAPACITY) break;
        if (alive.has(session.taskId)) continue;
        alive.set(session.taskId, { taskId: session.taskId, attemptId: session.attemptId });
      }
      for (const { taskId, attemptId } of snapshot.paused ?? []) {
        if (alive.size >= MAX_REPORTED_SESSIONS) break;
        if (!alive.has(taskId)) alive.set(taskId, { taskId, attemptId, paused: true });
      }
      const result = await this.api.reconcile([...alive.values()]).catch(() => null);
      reconciled = result !== null && result.ok;
    }
    await this.reload();
    return reconciled;
  }
}
