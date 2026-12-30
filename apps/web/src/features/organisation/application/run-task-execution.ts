import type { Id } from "@open-space/shared/domain";
import type { AliveSession } from "../domain/task";
import type { DispatchTasks } from "./dispatch-tasks";
import type { ReconcileTaskExecution } from "./reconcile-task-execution";
import type { RelayTaskLifecycle } from "./relay-task-lifecycle";
import type { ResumeOutcome, ResumeTaskExecution } from "./resume-task-execution";
import type { SerialQueue } from "./serial-queue";
import type { ExecutionNotice, TaskExecutionLink } from "./task-execution";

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
 */
export class RunTaskExecution {
  /** Numéro de la connexion courante (change au snapshot et à la perte du lien). */
  private generation = 0;
  /** Démarrages vus sur la connexion courante depuis son snapshot. */
  private startedSince: AliveSession[] = [];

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
    switch (notice.type) {
      case "unlinked":
        this.generation += 1;
        this.startedSince = [];
        this.dispatch.close();
        return;
      case "snapshot": {
        if (notice.replayed) {
          // Snapshot rejoué à un abonné tardif : vieux de toute la connexion. Il ne dit que la
          // capacité ; relayer ses fins ou réconcilier sur lui déclarerait perdues des tâches
          // démarrées depuis.
          this.dispatch.open(notice.capacity);
          await this.dispatch.request();
          return;
        }
        const generation = ++this.generation;
        this.startedSince = [];
        this.dispatch.close();
        await this.queue.run(() => this.reconcile.execute(notice, () => this.startedSince));
        if (generation !== this.generation) return;
        this.dispatch.open(notice.capacity);
        await this.dispatch.request();
        return;
      }
      case "started":
        this.startedSince.push({ taskId: notice.taskId, attemptId: notice.attemptId });
        await this.relay.relay(notice);
        return;
      case "completed":
      case "failed":
      case "paused":
      case "question": {
        const relayed = await this.relay.relay(notice);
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
}
