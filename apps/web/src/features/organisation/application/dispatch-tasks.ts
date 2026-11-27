import type { OrganisationApi } from "./organisation-api";
import { DISPATCH_POLL_MS, type Scheduler, type TaskExecutionLink } from "./task-execution";

/**
 * Répartiteur : réserve auprès du serveur les tâches à envoyer à l'ordinateur, puis les lance.
 * Fermé tant qu'aucun snapshot n'a été réconcilié sur la connexion courante (`open(capacity)`),
 * et après la perte du lien (`close()`). Une seule exécution à la fois : une demande reçue pendant
 * une exécution provoque une seule relance ensuite. Tant qu'il est ouvert, un passage périodique
 * rattrape les réservations refusées ou les tâches devenues éligibles sans événement.
 *
 * Si `launch` refuse (ordinateur déconnecté), rien n'est tenté de plus : la réservation expirera
 * côté serveur et la tâche redeviendra disponible.
 */
export class DispatchTasks {
  private capacity: number | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  private cancelPoll: (() => void) | null = null;

  constructor(
    private readonly api: OrganisationApi,
    private readonly link: Pick<TaskExecutionLink, "launch">,
    private readonly scheduler: Scheduler,
  ) {}

  /** Ouvre la répartition avec la capacité annoncée par l'ordinateur et démarre le passage périodique. */
  open(capacity: number): void {
    this.capacity = capacity;
    this.armPoll();
  }

  close(): void {
    this.capacity = null;
    this.again = false;
    this.cancelPoll?.();
    this.cancelPoll = null;
  }

  /** Demande un passage ; résolue quand il (et son éventuelle relance) est terminé. */
  request(): Promise<void> {
    if (this.capacity === null) return Promise.resolve();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.loop().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async loop(): Promise<void> {
    do {
      this.again = false;
      await this.once();
    } while (this.again && this.capacity !== null);
  }

  private async once(): Promise<void> {
    const capacity = this.capacity;
    if (capacity === null) return;
    const claimed = await this.api.claimTasks(capacity).catch(() => null);
    if (!claimed || !claimed.ok) return;
    for (const assignment of claimed.value) {
      if (!this.link.launch(assignment)) return;
    }
  }

  private armPoll(): void {
    this.cancelPoll?.();
    this.cancelPoll = this.scheduler.schedule(DISPATCH_POLL_MS, () => {
      void this.request();
      if (this.capacity !== null) this.armPoll();
    });
  }
}
