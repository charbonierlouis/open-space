import type { TaskAssignment } from "../domain/dispatch";
import type { AliveSession } from "../domain/task";
import type { OrganisationApi } from "./organisation-api";
import type { SerialQueue } from "./serial-queue";
import {
  DISPATCH_POLL_MS,
  MAX_DISPATCH_CAPACITY,
  OPEN_GATE,
  type DispatchGate,
  type Scheduler,
  type TaskExecutionLink,
} from "./task-execution";

/**
 * Répartiteur : réserve auprès du serveur les tâches à envoyer à l'ordinateur, puis les lance.
 * Fermé tant qu'aucun snapshot n'a été réconcilié sur la connexion courante (`open(capacity)`),
 * et après la perte du lien (`close()`). Une seule exécution à la fois : une demande reçue pendant
 * une exécution provoque une seule relance ensuite. Tant qu'il est ouvert, un passage périodique
 * rattrape les réservations refusées ou les tâches devenues éligibles sans événement.
 *
 * Chaque passage s'exécute dans la file série des relais : jamais pendant qu'un relais est en
 * attente ou rejoué (réserver sous une tentative neuve alors qu'un `task.started` n'est pas écrit
 * mène à une double exécution). La capacité est plafonnée à `MAX_DISPATCH_CAPACITY`.
 *
 * `gate` (pause de l'utilisation de Claude) : fermée, un passage ne réserve rien ; la reprise a lieu
 * au passage suivant (périodique, ou demandé par la composition à la remise à zéro).
 *
 * Si `launch` refuse (ordinateur déconnecté), rien n'est tenté de plus : la réservation expirera
 * côté serveur et la tâche redeviendra disponible.
 */
export class DispatchTasks {
  private capacity: number | null = null;
  private alive: () => readonly AliveSession[] | null = () => null;
  private admits: (assignment: TaskAssignment) => boolean = () => true;
  private running: Promise<void> | null = null;
  private again = false;
  private cancelPoll: (() => void) | null = null;
  private readonly capacityListeners = new Set<() => void>();

  constructor(
    private readonly api: OrganisationApi,
    private readonly link: Pick<TaskExecutionLink, "launch">,
    private readonly scheduler: Scheduler,
    private readonly queue: SerialQueue,
    private readonly gate: DispatchGate = OPEN_GATE,
  ) {}

  /**
   * Ouvre la répartition avec la capacité annoncée par l'ordinateur et démarre le passage périodique.
   * `alive` est lue à chaque passage ; `null` : sessions inconnues, le champ n'est pas envoyé.
   * `admits` : dernier mot avant l'envoi de chaque affectation ; `false`, elle n'est pas envoyée.
   */
  open(
    capacity: number,
    alive: () => readonly AliveSession[] | null = () => null,
    admits: (assignment: TaskAssignment) => boolean = () => true,
  ): void {
    this.alive = alive;
    this.admits = admits;
    this.setCapacity(Math.min(capacity, MAX_DISPATCH_CAPACITY));
    this.armPoll();
  }

  close(): void {
    this.setCapacity(null);
    this.again = false;
    this.cancelPoll?.();
    this.cancelPoll = null;
  }

  /** Capacité annoncée par l'ordinateur relié (#412) ; `null` tant qu'elle est inconnue. */
  announcedCapacity(): number | null {
    return this.capacity;
  }

  onCapacityChange(listener: () => void): () => void {
    this.capacityListeners.add(listener);
    return () => void this.capacityListeners.delete(listener);
  }

  private setCapacity(capacity: number | null): void {
    if (this.capacity === capacity) return;
    this.capacity = capacity;
    for (const listener of this.capacityListeners) listener();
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

  private once(): Promise<void> {
    return this.queue.run(async () => {
      // Lue une fois la file libre : une fermeture entre-temps annule le passage.
      const capacity = this.capacity;
      if (capacity === null) return;
      // Limite d'utilisation atteinte (#15) : rien n'est réservé, le prochain passage réessaie.
      if (this.gate.isPaused()) return;
      // Lues ici, une fois la file libre : les démarrages déjà reçus sont écrits et annoncés.
      const alive = this.alive() ?? undefined;
      const claimed = await this.api.claimTasks(capacity, alive).catch(() => null);
      if (!claimed || !claimed.ok) return;
      for (const assignment of claimed.value) {
        if (!this.admits(assignment)) continue;
        if (!this.link.launch(assignment)) return;
      }
    });
  }

  private armPoll(): void {
    this.cancelPoll?.();
    this.cancelPoll = this.scheduler.schedule(DISPATCH_POLL_MS, () => {
      void this.request();
      if (this.capacity !== null) this.armPoll();
    });
  }
}
