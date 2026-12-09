import { describe, expect, it } from "vitest";
import { DetectBridge, DETECT_INTERVAL_MS } from "./detect-bridge";
import type {
  BridgeEndpoint,
  BridgeTransport,
  Scheduler,
  TransportHandle,
  TransportHandlers,
} from "./ports";

class FakeTransport implements BridgeTransport {
  readonly opened: { url: string; handlers: TransportHandlers; closed: boolean }[] = [];
  open(url: string, handlers: TransportHandlers): TransportHandle {
    const entry = { url, handlers, closed: false };
    this.opened.push(entry);
    return {
      send: () => {},
      close: () => {
        entry.closed = true;
      },
    };
  }
}

class FakeScheduler implements Scheduler {
  readonly tasks: { delayMs: number; task: () => void; cancelled: boolean }[] = [];
  schedule(delayMs: number, task: () => void): () => void {
    const entry = { delayMs, task, cancelled: false };
    this.tasks.push(entry);
    return () => {
      entry.cancelled = true;
    };
  }
  /** Exécute la prochaine tâche programmée, non annulée. */
  runNext(): void {
    const next = this.tasks.find((entry) => !entry.cancelled);
    if (!next) throw new Error("aucune tâche");
    next.cancelled = true;
    next.task();
  }
  pending(): number {
    return this.tasks.filter((entry) => !entry.cancelled).length;
  }
}

const endpoint: BridgeEndpoint = {
  defaultPort: () => 4317,
  urlFor: (port) => `ws://127.0.0.1:${port}`,
};

function setup() {
  const transport = new FakeTransport();
  const scheduler = new FakeScheduler();
  const detect = new DetectBridge(transport, scheduler, endpoint);
  const found: string[] = [];
  const stop = detect.watch(() => found.push("found"));
  return { transport, scheduler, found, stop };
}

describe("DetectBridge : l'application répond-elle sur cet ordinateur ?", () => {
  it("sonde l'adresse par défaut dès le départ", () => {
    const { transport } = setup();
    expect(transport.opened.map((entry) => entry.url)).toEqual(["ws://127.0.0.1:4317"]);
  });

  it("signale l'application dès que la connexion s'ouvre, puis arrête la sonde", () => {
    const { transport, scheduler, found } = setup();
    transport.opened[0]?.handlers.onOpen();
    expect(found).toEqual(["found"]);
    expect(transport.opened[0]?.closed).toBe(true);
    expect(scheduler.pending()).toBe(0);
  });

  it("réessaie après un délai quand rien ne répond (connexion fermée)", () => {
    const { transport, scheduler, found } = setup();
    transport.opened[0]?.handlers.onClose(1006);
    expect(found).toEqual([]);
    expect(scheduler.tasks[0]?.delayMs).toBe(DETECT_INTERVAL_MS);
    scheduler.runNext();
    expect(transport.opened).toHaveLength(2);
    transport.opened[1]?.handlers.onOpen();
    expect(found).toEqual(["found"]);
  });

  it("ferme une sonde restée muette avant d'en ouvrir une autre", () => {
    const { transport, scheduler, found } = setup();
    // Aucune ouverture ni fermeture : le délai de la sonde expire.
    scheduler.runNext();
    expect(transport.opened[0]?.closed).toBe(true);
    expect(found).toEqual([]);
    expect(scheduler.pending()).toBe(1);
  });

  it("n'avertit qu'une fois, même si la connexion s'ouvre deux fois", () => {
    const { transport, found } = setup();
    transport.opened[0]?.handlers.onOpen();
    transport.opened[0]?.handlers.onOpen();
    expect(found).toEqual(["found"]);
  });

  it("n'ouvre plus rien après l'arrêt", () => {
    const { transport, scheduler, found, stop } = setup();
    stop();
    expect(transport.opened[0]?.closed).toBe(true);
    expect(scheduler.pending()).toBe(0);
    transport.opened[0]?.handlers.onOpen();
    expect(found).toEqual([]);
  });
});
