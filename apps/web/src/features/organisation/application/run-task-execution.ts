import type { Id } from "@open-space/shared/domain";
import type { TaskAssignment } from "../domain/dispatch";
import type { AliveSession } from "../domain/task";
import type { DispatchTasks } from "./dispatch-tasks";
import type { ReconcileTaskExecution } from "./reconcile-task-execution";
import type { RelayTaskLifecycle } from "./relay-task-lifecycle";
import type { ResumeOutcome, ResumeTaskExecution } from "./resume-task-execution";
import type { SerialQueue } from "./serial-queue";
import {
  MAX_DISPATCH_CAPACITY,
  MAX_UNANSWERED_LAUNCHES,
  UNANSWERED_LAUNCH_MESSAGE,
  type ExecutionNotice,
  type SnapshotNotice,
  type TaskExecutionLink,
} from "./task-execution";

/** Une session par tâche (la plus récente gagne), au plus le plafond accepté par le serveur. */
function withSessions(
  known: readonly AliveSession[],
  added: readonly AliveSession[],
): AliveSession[] {
  const byTask = new Map(
    [...known, ...added].map(({ taskId, attemptId }) => [taskId, { taskId, attemptId }]),
  );
  return [...byTask.values()].slice(-MAX_DISPATCH_CAPACITY);
}

/** Sessions que l'ordinateur tient ; celles en pause (#423) d'abord : au plafond, celles qui tournent priment. */
const heldSessions = ({ paused = [], running }: SnapshotNotice): AliveSession[] => [
  ...paused,
  ...running,
];

/**
 * Chef d'orchestre de l'exécution des tâches côté navigateur : écoute le lien vers l'ordinateur et
 * enchaîne relais, réconciliation et répartition.
 *  - snapshot rejoué (abonné tardif) : capacité seulement, répartition ouverte, ni relais ni
 *    réconciliation ;
 *  - snapshot : répartition fermée, réconciliation (en série), puis répartition ouverte avec la
 *    capacité annoncée et un premier passage ;
 *  - started / completed / failed / question / rejected : relais en série ; une fin relayée (réussie,
 *    en échec ou sur une question : l'agent est libre) relance la répartition, jamais un refus ni un démarrage ;
 *  - paused (#423) : relais, puis répartition (la place est libre) ; resume_refused : pause rétablie ;
 *  - unlinked : répartition fermée.
 *
 * La liste des sessions vivantes (instantané, plus les démarrages, moins les fins ; une tâche en pause y reste) accompagne chaque
 * passage de répartition : le serveur ne libère jamais une étape qui y figure.
 *
 * Une tâche envoyée `MAX_UNANSWERED_LAUNCHES` fois sans aucune réponse n'est plus renvoyée : elle est
 * refusée avec un motif lisible et attend l'utilisateur. Le compte vaut pour cet onglet et cette connexion.
 */
export class RunTaskExecution {
  /** Numéro de la connexion courante (change au snapshot et à la perte du lien). */
  private generation = 0;
  /** Démarrages vus sur la connexion courante depuis son snapshot. */
  private startedSince: AliveSession[] = [];
  /** Sessions vivantes sur l'ordinateur ; `null` tant qu'aucun instantané n'est connu. */
  private alive: AliveSession[] | null = null;
  /** Envois restés sans réponse, par tâche, sur la connexion courante. */
  private readonly unanswered = new Map<string, number>();

  constructor(
    private readonly link: TaskExecutionLink,
    private readonly relay: RelayTaskLifecycle,
    private readonly reconcile: ReconcileTaskExecution,
    private readonly dispatch: DispatchTasks,
    private readonly queue: SerialQueue,
    private readonly resumption: ResumeTaskExecution,
  ) {}

  /**
   * Se met à l'écoute du lien (repart d'un état propre : le relais arrêté par un `start()` précédent
   * est repris, StrictMode et Fast Refresh redémarrent la même instance) ; renvoie l'arrêt : désabonnement, répartition fermée (plus de
   * passage périodique), démarrages oubliés, rejeux de relais annulés.
   */
  start(): () => void {
    this.relay.resume();
    // Un échec inattendu (rechargement, adapter) ne doit pas interrompre l'écoute du lien.
    const unsubscribe = this.link.subscribe(
      (notice) => void this.handle(notice).catch(() => undefined),
    );
    return () => {
      unsubscribe();
      this.generation += 1;
      this.startedSince = [];
      this.alive = null;
      this.unanswered.clear();
      this.dispatch.close();
      this.relay.stop();
    };
  }

  /** Changement local des tâches (création, affectation…) : demande un passage de répartition. */
  requestDispatch(): Promise<void> {
    return this.dispatch.request();
  }

  /** Reprend une tâche en pause (#423) ; le motif si rien n'est parti. */
  resume(taskId: Id): Promise<ResumeOutcome> {
    return this.resumption.execute(taskId);
  }

  /** Capacité annoncée par l'ordinateur relié, et ses changements : l'écran explique l'attente (#412). */
  announcedCapacity(): number | null {
    return this.dispatch.announcedCapacity();
  }

  onCapacityChange(listener: () => void): () => void {
    return this.dispatch.onCapacityChange(listener);
  }

  async handle(notice: ExecutionNotice): Promise<void> {
    if ("taskId" in notice) this.unanswered.delete(notice.taskId);
    switch (notice.type) {
      case "unlinked":
        this.generation += 1;
        this.startedSince = [];
        this.alive = null;
        this.unanswered.clear();
        this.dispatch.close();
        return;
      case "snapshot": {
        if (notice.replayed) {
          // Snapshot rejoué à un abonné tardif : vieux de toute la connexion. Il ne dit que la
          // capacité ; relayer ses fins ou réconcilier sur lui déclarerait perdues des tâches
          // démarrées depuis.
          this.alive = withSessions(heldSessions(notice), this.alive ?? []);
          this.openDispatch(notice.capacity);
          await this.dispatch.request();
          return;
        }
        const generation = ++this.generation;
        this.startedSince = [];
        this.alive = withSessions([], heldSessions(notice));
        this.dispatch.close();
        await this.queue.run(() => this.reconcile.execute(notice, () => this.startedSince));
        if (generation !== this.generation) return;
        this.openDispatch(notice.capacity);
        await this.dispatch.request();
        return;
      }
      case "started":
        // Avant tout `await` : un passage déjà en file doit la voir.
        if (this.alive) this.alive = withSessions(this.alive, [notice]);
        this.startedSince.push({ taskId: notice.taskId, attemptId: notice.attemptId });
        await this.relay.relay(notice);
        return;
      case "completed":
      case "failed":
      case "paused":
      case "question": {
        const relayed = await this.relay.relay(notice);
        // Retirée seulement une fois sa fin traitée : un passage en file avant elle la voit encore.
        // En pause (#423), l'ordinateur tient toujours la session : elle reste dans la liste.
        if (notice.type !== "paused") {
          this.alive =
            this.alive?.filter((session) => session.attemptId !== notice.attemptId) ?? null;
        }
        if (relayed !== "failed") await this.dispatch.request();
        return;
      }
      case "resume_refused":
        return this.resumption.refused(notice.taskId, notice.attemptId);
      case "rejected":
        await this.relay.relay(notice);
        return;
    }
  }

  private openDispatch(capacity: number): void {
    this.dispatch.open(
      capacity,
      () => this.alive,
      (assignment) => this.admits(assignment),
    );
  }

  /** Compte l'envoi ; au-delà du plafond, le refuse et le fait savoir au serveur. */
  private admits({ taskId, attemptId, agent }: TaskAssignment): boolean {
    const sent = this.unanswered.get(taskId) ?? 0;
    if (sent < MAX_UNANSWERED_LAUNCHES) {
      this.unanswered.set(taskId, sent + 1);
      return true;
    }
    this.unanswered.delete(taskId);
    // Sans attendre : appelé depuis un passage, le relais prend la suite dans la même file série.
    void this.relay
      .relay({
        type: "rejected",
        taskId,
        agentId: agent.id,
        attemptId,
        reason: "invalid_command",
        message: UNANSWERED_LAUNCH_MESSAGE,
      })
      .catch(() => undefined);
    return false;
  }
}
