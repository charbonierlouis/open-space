import type { Id } from "@open-space/shared/domain";
import type { OrganisationApi } from "./organisation-api";
import type { RelayTaskLifecycle } from "./relay-task-lifecycle";
import type { SerialQueue } from "./serial-queue";
import type { TaskExecutionLink } from "./task-execution";

export type ResumeOutcome =
  { readonly sent: true } | { readonly sent: false; readonly message: string };

const OFFLINE = "L'ordinateur n'est pas relié. Ouvrez Open Space sur votre ordinateur.";
const UNAVAILABLE = "Le serveur ne répond pas. Réessayez dans un instant.";

/**
 * Cas d'usage : reprend une tâche en pause (#423). Le serveur prend d'abord la place et donne la
 * configuration actuelle de l'agent, puis l'ordinateur reprend la session. Si la demande ne part pas ou
 * est refusée, la pause est relayée de nouveau : la place prise pour rien est rendue. Dans la file
 * série des relais, donc jamais pendant une répartition ou une réconciliation.
 */
export class ResumeTaskExecution {
  /** Agent de chaque reprise envoyée : le refus de l'ordinateur ne le rappelle pas. */
  private readonly agents = new Map<Id, Id>();

  constructor(
    private readonly api: Pick<OrganisationApi, "resumeTask">,
    private readonly link: Pick<TaskExecutionLink, "resume">,
    private readonly relay: Pick<RelayTaskLifecycle, "deliver" | "relay">,
    private readonly queue: SerialQueue,
    private readonly reload: () => Promise<void>,
    private readonly capacity: () => number | null,
  ) {}

  execute(taskId: Id): Promise<ResumeOutcome> {
    return this.queue.run(async () => {
      const capacity = this.capacity();
      if (capacity === null) return { sent: false, message: OFFLINE };
      const resumed = await this.api.resumeTask(taskId, capacity).catch(() => null);
      if (!resumed?.ok) {
        // Déjà reprise ou terminée ailleurs : montrer l'état réel.
        await this.reload();
        const failure = resumed?.error;
        return {
          sent: false,
          message: failure?.kind === "rejected" ? failure.message : UNAVAILABLE,
        };
      }
      const { attemptId, agent } = resumed.value;
      this.agents.set(taskId, agent.id);
      const sent = this.link.resume(resumed.value);
      if (!sent) {
        this.agents.delete(taskId);
        await this.relay.deliver({ type: "paused", taskId, agentId: agent.id, attemptId });
      }
      await this.reload();
      return sent ? { sent } : { sent, message: OFFLINE };
    });
  }

  /** L'ordinateur a refusé la reprise envoyée par cet onglet : la tâche est toujours en pause. */
  async refused(taskId: Id, attemptId: Id): Promise<void> {
    const agentId = this.agents.get(taskId);
    if (agentId === undefined) return;
    this.agents.delete(taskId);
    await this.relay.relay({ type: "paused", taskId, agentId, attemptId });
  }
}
