import type { TaskLifecycleEvent } from "../domain/task-lifecycle";
import type { OrganisationApi } from "./organisation-api";
import type { SerialQueue } from "./serial-queue";
import { RELAY_RETRY_BASE_MS, RELAY_RETRY_MAX_MS, type Scheduler } from "./task-execution";

/**
 * `applied` / `ignored` : le serveur a répondu (un refus définitif 4xx compte comme `ignored`) ;
 * `failed` : abandonné parce que le relais a été arrêté.
 */
export type RelayResult = "applied" | "ignored" | "failed";

/**
 * Cas d'usage : relaie au serveur un événement du cycle de vie d'une tâche (`task.started`,
 * `completed`, `failed`, `rejected`) puis recharge la session pour que l'interface reflète l'état
 * écrit. Les relais passent par une file série : jamais deux en même temps, dans l'ordre d'arrivée.
 *
 * Un relais n'est jamais perdu : une panne passagère (réseau, 5xx) le laisse **en tête de la file**,
 * rejoué avec un délai croissant (1 s, 2 s, 4 s… plafonné à 30 s) ; comme la répartition passe par la
 * même file, rien n'est réparti tant qu'un relais est en attente. Un refus définitif (4xx : tâche
 * supprimée, identifiant invalide) est ignoré : le rejouer n'y changerait rien. Le serveur est
 * idempotent (par tentative) : un autre onglet a pu relayer le même événement.
 *
 * À la perte du lien (`unlinked`) la file est conservée (une fin reste vraie). À l'arrêt (`stop()`,
 * démontage) les rejeux sont annulés et les événements en attente abandonnés : le bridge rejoue ses
 * fins récentes et ses sessions en cours au snapshot suivant. L'arrêt n'est pas définitif : `resume()`
 * (au redémarrage de l'exécution, StrictMode ou Fast Refresh) repart d'un état propre.
 */
export class RelayTaskLifecycle {
  private stopped = false;
  /** Change à chaque arrêt : un rejeu lancé avant l'arrêt ne reprend pas après un `resume()`. */
  private epoch = 0;
  private cancelWait: (() => void) | null = null;
  private wake: (() => void) | null = null;

  constructor(
    private readonly api: OrganisationApi,
    private readonly reload: () => Promise<void>,
    private readonly queue: SerialQueue,
    private readonly scheduler: Scheduler,
  ) {}

  relay(event: TaskLifecycleEvent): Promise<RelayResult> {
    return this.queue.run(async () => {
      const delivered = await this.deliver(event);
      if (delivered === "applied") await this.reload();
      return delivered;
    });
  }

  /**
   * Remise avec rejeu, **sans** passer par la file et sans recharger la session : pour un travail
   * déjà dans la file série (la réconciliation, qui recharge à la fin), sinon il s'attendrait lui-même.
   */
  async deliver(event: TaskLifecycleEvent): Promise<RelayResult> {
    const epoch = this.epoch;
    for (let failures = 0; !this.stopped && epoch === this.epoch; failures += 1) {
      const relayed = await this.api.relayLifecycleEvent(event).catch(() => null);
      if (relayed?.ok) {
        return relayed.value.outcome;
      }
      if (relayed && relayed.error.kind === "rejected") return "ignored";
      await this.wait(Math.min(RELAY_RETRY_BASE_MS * 2 ** failures, RELAY_RETRY_MAX_MS));
    }
    return "failed";
  }

  /** Reprend après un `stop()` : les relais suivants sont de nouveau remis au serveur. */
  resume(): void {
    this.stopped = false;
  }

  /** Annule le rejeu en attente ; les relais suivants sont abandonnés jusqu'à `resume()`. */
  stop(): void {
    this.stopped = true;
    this.epoch += 1;
    this.cancelWait?.();
    this.cancelWait = null;
    this.wake?.();
    this.wake = null;
  }

  private wait(delayMs: number): Promise<void> {
    return new Promise<void>((resolve) => {
      this.wake = resolve;
      this.cancelWait = this.scheduler.schedule(delayMs, () => {
        this.cancelWait = null;
        this.wake = null;
        resolve();
      });
    });
  }
}
