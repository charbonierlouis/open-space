import type { DeliverableTransport } from "../application/ports/deliverable-transport";
import type { FileRevealer } from "../application/ports/file-revealer";
import type { WorkspaceEvent } from "../domain/workspace/events";

/**
 * Canal de réponse en mémoire : conserve les événements envoyés ; `hold()` met la contre-pression en
 * attente (chaque `drained()` reste pendante jusqu'à `releaseOne()` ou `open()`).
 */
export class RecordingDeliverableTransport implements DeliverableTransport {
  readonly events: WorkspaceEvent[] = [];
  private held = false;
  private readonly waiting: Array<() => void> = [];

  /** Nombre d'appels à `drained()` en attente. */
  get pendingDrains(): number {
    return this.waiting.length;
  }

  hold(): void {
    this.held = true;
  }

  /** Lève la contre-pression : tout ce qui attend repart, et les appels suivants sont immédiats. */
  open(): void {
    this.held = false;
    for (const resolve of this.waiting.splice(0)) resolve();
  }

  releaseOne(): void {
    this.waiting.shift()?.();
  }

  send(event: WorkspaceEvent): void {
    this.events.push(event);
  }

  drained(): Promise<void> {
    if (!this.held) return Promise.resolve();
    return new Promise<void>((resolve) => this.waiting.push(resolve));
  }
}

/** Faux explorateur de fichiers : enregistre les fichiers révélés ; réponse et attente réglables. */
export class FakeFileRevealer implements FileRevealer {
  readonly revealed: string[] = [];
  outcome: "revealed" | "unavailable" = "revealed";
  private held = false;
  private readonly waiting: Array<() => void> = [];

  /** Nombre d'ouvertures en attente. */
  get pending(): number {
    return this.waiting.length;
  }

  /** Met les réponses en attente (`false` : les rend à nouveau immédiates). */
  hold(on = true): void {
    this.held = on;
  }

  releaseAll(): void {
    for (const resolve of this.waiting.splice(0)) resolve();
  }

  async reveal(file: string): Promise<"revealed" | "unavailable"> {
    this.revealed.push(file);
    if (this.held) await new Promise<void>((resolve) => this.waiting.push(resolve));
    return this.outcome;
  }
}
