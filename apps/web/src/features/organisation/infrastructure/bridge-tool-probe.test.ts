import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";
import { BridgeToolProbe, PROBE_TIMEOUT_MS } from "./bridge-tool-probe";

type Signal =
  { type: "message"; message: ChannelMessage; replayed?: boolean } | { type: "unlinked" };

/** Double du lien vers le bridge : enregistre ce qui part, rejoue ce que le bridge « répond ». */
class FakeChannel implements ChannelLike {
  readonly posted: ChannelMessage[] = [];
  open = true;
  private readonly listeners = new Set<(signal: Signal) => void>();
  subscribe(listener: (signal: Signal) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  post(message: ChannelMessage): boolean {
    if (!this.open) return false;
    this.posted.push(message);
    return true;
  }
  receive(message: ChannelMessage, replayed = false): void {
    for (const l of this.listeners) l({ type: "message", message, ...(replayed && { replayed }) });
  }
  unlink(): void {
    for (const l of this.listeners) l({ type: "unlinked" });
  }
  get listenerCount(): number {
    return this.listeners.size;
  }
}

describe("BridgeToolProbe", () => {
  let channel: FakeChannel;
  let ids: number;
  let probe: BridgeToolProbe;

  beforeEach(() => {
    vi.useFakeTimers();
    channel = new FakeChannel();
    ids = 0;
    probe = new BridgeToolProbe(channel, { newRequestId: () => `req-${++ids}` });
  });
  afterEach(() => vi.useRealTimers());

  const requestId = () => channel.posted.at(-1)!.requestId as string;

  it("envoie tools.probe avec un identifiant de demande et l'adresse", () => {
    void probe.probe("https://exemple.fr/mcp");
    expect(channel.posted).toEqual([
      { type: "tools.probe", requestId: "req-1", url: "https://exemple.fr/mcp" },
    ]);
  });

  it("rend la réponse tools.probed portant le même identifiant", async () => {
    const answer = probe.probe("https://exemple.fr/mcp");
    channel.receive({
      type: "tools.probed",
      requestId: requestId(),
      outcome: "open",
      transport: "http",
      serverName: "Exemple",
    });
    expect(await answer).toEqual({ outcome: "open", transport: "http", serverName: "Exemple" });
  });

  it("oauth et clé requise : le transport n'est gardé que s'il est lisible", async () => {
    const a = probe.probe("https://exemple.fr/mcp");
    channel.receive({
      type: "tools.probed",
      requestId: requestId(),
      outcome: "oauth",
      transport: "x",
    });
    expect(await a).toEqual({ outcome: "oauth" });
    const b = probe.probe("https://exemple.fr/mcp");
    channel.receive({
      type: "tools.probed",
      requestId: requestId(),
      outcome: "key_required",
      transport: "sse",
    });
    expect(await b).toEqual({ outcome: "key_required", transport: "sse" });
  });

  it.each(["not_mcp", "unreachable", "invalid", "forbidden_address", "rate_limited"] as const)(
    "%s : l'issue seule, sans le reste du message",
    async (outcome) => {
      const answer = probe.probe("https://exemple.fr/mcp");
      channel.receive({
        type: "tools.probed",
        requestId: requestId(),
        outcome,
        serverName: "ignoré",
        secret: "ignoré",
      });
      expect(await answer).toEqual({ outcome });
    },
  );

  it("« open » sans transport lisible est ignoré (le délai le clôt)", async () => {
    const answer = probe.probe("https://exemple.fr/mcp");
    channel.receive({ type: "tools.probed", requestId: requestId(), outcome: "open" });
    await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS);
    expect(await answer).toEqual({ outcome: "timeout" });
  });

  it("une issue inconnue ou un nom hors bornes n'est pas relayé tel quel", async () => {
    const odd = probe.probe("https://exemple.fr/mcp");
    channel.receive({ type: "tools.probed", requestId: requestId(), outcome: "bizarre" });
    channel.receive({
      type: "tools.probed",
      requestId: requestId(),
      outcome: "open",
      transport: "http",
      serverName: "x".repeat(200),
    });
    expect(await odd).toEqual({ outcome: "open", transport: "http" });
  });

  it("ignore une réponse d'une autre demande ou rejouée", async () => {
    const answer = probe.probe("https://exemple.fr/mcp");
    channel.receive({ type: "tools.probed", requestId: "autre", outcome: "oauth" });
    channel.receive(
      { type: "tools.probed", requestId: requestId(), outcome: "oauth", transport: "http" },
      true,
    );
    await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS);
    expect(await answer).toEqual({ outcome: "timeout" });
  });

  it("délai dépassé : « timeout », et l'écoute est retirée", async () => {
    const answer = probe.probe("https://exemple.fr/mcp");
    expect(channel.listenerCount).toBe(1);
    await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS);
    expect(await answer).toEqual({ outcome: "timeout" });
    expect(channel.listenerCount).toBe(0);
  });

  it("une réponse à temps annule le délai et retire l'écoute", async () => {
    const answer = probe.probe("https://exemple.fr/mcp");
    channel.receive({ type: "tools.probed", requestId: requestId(), outcome: "not_mcp" });
    await answer;
    expect(channel.listenerCount).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("bridge non relié (rien n'est parti) : « not_linked » tout de suite, sans écoute restante", async () => {
    channel.open = false;
    expect(await probe.probe("https://exemple.fr/mcp")).toEqual({ outcome: "not_linked" });
    expect(channel.listenerCount).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("lien perdu pendant l'attente : « not_linked »", async () => {
    const answer = probe.probe("https://exemple.fr/mcp");
    channel.unlink();
    expect(await answer).toEqual({ outcome: "not_linked" });
  });

  it("le bridge refuse la demande (error avec cet identifiant) : « failed », pas « invalid »", async () => {
    const answer = probe.probe("https://exemple.fr/mcp");
    channel.receive({ type: "error", requestId: requestId(), message: "détail du bridge" });
    expect(await answer).toEqual({ outcome: "failed" });
  });
});
