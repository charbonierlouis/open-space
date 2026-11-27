import type { TaskLifecycleEvent } from "../domain/task-lifecycle";
import type { OrganisationApi } from "./organisation-api";
import type { SerialQueue } from "./serial-queue";

export type RelayResult = "applied" | "ignored" | "failed";

/**
 * Cas d'usage : relaie au serveur un événement du cycle de vie d'une tâche (`task.started`,
 * `completed`, `failed`, `rejected`) puis recharge la session pour que l'interface reflète l'état
 * écrit. Les relais passent par une file série : jamais deux en même temps, dans l'ordre d'arrivée.
 * Le serveur est idempotent (par tentative) : un autre onglet a pu relayer le même événement.
 */
export class RelayTaskLifecycle {
  constructor(
    private readonly api: OrganisationApi,
    private readonly reload: () => Promise<void>,
    private readonly queue: SerialQueue,
  ) {}

  relay(event: TaskLifecycleEvent): Promise<RelayResult> {
    return this.queue.run(async () => {
      const relayed = await this.api.relayLifecycleEvent(event).catch(() => null);
      if (!relayed || !relayed.ok) return "failed";
      if (relayed.value.outcome === "ignored") return "ignored";
      await this.reload();
      return "applied";
    });
  }
}
