import type {
  AgentSessionLauncher,
  LaunchedSession,
  LaunchRequest,
  SessionCallbacks,
} from "../application/ports/agent-session-launcher";
import type { SessionMessage } from "../domain/sessions/session-message";

type Item =
  | { kind: "message"; message: SessionMessage }
  | { kind: "error"; error: unknown }
  | { kind: "end" };

/** Une session lancée, pilotée à la main : le test alimente (`push`), fait échouer ou termine le flux. */
export class FakeLaunch {
  /** Nombre de fois où le flux a été quitté (fermeture de la session). */
  closed = 0;
  /** Messages de l'utilisateur transmis pendant la session (#420). */
  readonly sent: Array<{ messageId: string; text: string }> = [];
  /** `false` : simule un flux d'entrée déjà fermé. */
  acceptsMessages = true;
  /** Nombre d'interruptions demandées (#422) ; le test simule ensuite la réaction du moteur. */
  interrupts = 0;
  private readonly queue: Item[] = [];
  private wake: (() => void) | undefined;

  constructor(
    readonly request: LaunchRequest,
    readonly callbacks: SessionCallbacks,
    readonly signal: AbortSignal,
  ) {}

  push(message: SessionMessage): void {
    this.put({ kind: "message", message });
  }

  fail(error: unknown): void {
    this.put({ kind: "error", error });
  }

  end(): void {
    this.put({ kind: "end" });
  }

  private put(item: Item): void {
    this.queue.push(item);
    this.wake?.();
  }

  send(messageId: string, text: string): boolean {
    if (this.acceptsMessages) this.sent.push({ messageId, text });
    return this.acceptsMessages;
  }

  async *stream(): AsyncGenerator<SessionMessage> {
    try {
      for (;;) {
        while (this.queue.length === 0) {
          await new Promise<void>((resolve) => (this.wake = resolve));
        }
        const item = this.queue.shift()!;
        if (item.kind === "end") return;
        if (item.kind === "error") throw item.error;
        yield item.message;
      }
    } finally {
      this.closed += 1;
    }
  }
}

/** Faux lanceur de sessions : ne réagit PAS à l'abort (simule un moteur qui répond encore après). */
export class FakeAgentSessionLauncher implements AgentSessionLauncher {
  readonly launches: FakeLaunch[] = [];
  /** Si défini, `launch` lève cette erreur (échec synchrone au démarrage). */
  launchError: unknown;

  launch(
    request: LaunchRequest,
    callbacks: SessionCallbacks,
    signal: AbortSignal,
  ): LaunchedSession {
    if (this.launchError !== undefined) throw this.launchError;
    const launch = new FakeLaunch(request, callbacks, signal);
    this.launches.push(launch);
    return Object.assign(launch.stream(), {
      send: (messageId: string, text: string) => launch.send(messageId, text),
      interrupt: () => void (launch.interrupts += 1),
    });
  }
}
