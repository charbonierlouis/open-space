import { describe, expect, it } from "vitest";
import { DetectBridge, DETECT_INTERVAL_MS } from "./detect-bridge";
import type {
  BridgeEndpoint,
  BridgeTransport,
  Scheduler,
  VisibilitySource,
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

class FakeVisibility implements VisibilitySource {
  visible = true;
  private listeners = new Set<() => void>();
  isVisible(): boolean {
    return this.visible;
  }
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  set(visible: boolean): void {
    this.visible = visible;
    for (const listener of [...this.listeners]) listener();
  }
  get listening(): number {
    return this.listeners.size;
  }
}

const endpoint: BridgeEndpoint = {
  defaultPort: () => 4317,
  urlFor: (port) => `ws://127.0.0.1:${port}`,
};

function setup(visible = true) {
  const transport = new FakeTransport();
  const scheduler = new FakeScheduler();
  const visibility = new FakeVisibility();
  visibility.visible = visible;
  const detect = new DetectBridge(transport, scheduler, endpoint, visibility);
  const found: string[] = [];
  const stop = detect.watch(() => found.push("found"));
  return { transport, scheduler, found, stop, visibility };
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

  it("ne sonde pas tant que l'onglet est caché, et reprend dès qu'il redevient visible", () => {
    const { transport, scheduler, visibility } = setup(false);
    expect(transport.opened).toHaveLength(0);
    expect(scheduler.pending()).toBe(0);
    visibility.set(true);
    expect(transport.opened).toHaveLength(1);
  });

  it("met la sonde en pause quand l'onglet se cache (connexion fermée, aucun délai en attente)", () => {
    const { transport, scheduler, visibility } = setup();
    visibility.set(false);
    expect(transport.opened[0]?.closed).toBe(true);
    expect(scheduler.pending()).toBe(0);
    visibility.set(true);
    expect(transport.opened).toHaveLength(2);
  });

  it("ne démarre pas deux sondes si la visibilité est signalée deux fois", () => {
    const { transport, visibility } = setup();
    visibility.set(true);
    expect(transport.opened).toHaveLength(1);
  });

  it("cesse d'écouter la visibilité à l'arrêt", () => {
    const { visibility, stop } = setup();
    stop();
    expect(visibility.listening).toBe(0);
  });
});
