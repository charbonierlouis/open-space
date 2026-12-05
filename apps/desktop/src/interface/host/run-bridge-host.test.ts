import { describe, expect, it, vi } from "vitest";
import type { BridgeHostMessage } from "../../application/ports/bridge-host-message";
import type { HostChannel } from "./host-channel";
import { runBridgeHost, type StartBridge } from "./run-bridge-host";

class FakeChannel implements HostChannel {
  readonly sent: BridgeHostMessage[] = [];
  private messageListener: (raw: unknown) => void = () => {};
  private closeListener: () => void = () => {};
  send(message: BridgeHostMessage): void {
    this.sent.push(message);
  }
  onMessage(listener: (raw: unknown) => void): void {
    this.messageListener = listener;
  }
  onClose(listener: () => void): void {
    this.closeListener = listener;
  }
  receive(raw: unknown) {
    this.messageListener(raw);
  }
  close() {
    this.closeListener();
  }
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function setup(start?: Partial<{ failure: Error; closeFailure: Error; hold: boolean }>) {
  const channel = new FakeChannel();
  const exit = vi.fn();
  const close = vi.fn(async () => {
    if (start?.closeFailure) throw start.closeFailure;
  });
  let release: () => void = () => {};
  const startBridge: StartBridge = async (options) => {
    if (start?.hold) await new Promise<void>((resolve) => (release = resolve));
    if (start?.failure) throw start.failure;
    const server = { host: "127.0.0.1", port: 4317, token: "t", broadcast: () => {}, close };
    const config = { host: "127.0.0.1" } as never;
    options.onListening?.(server, config);
    options.pairingDisplay?.show({ code: "ABC123", expiresAt: 42 });
    options.pairingDisplay?.showLocked(99);
    options.onLinkedConnectionsChange?.(2);
    options.onAuthenticationExpired?.();
    options.logger?.info("ligne");
    options.logger?.error("panne", new Error("cause"));
    return { server, config };
  };
  const done = runBridgeHost(channel, { start: startBridge, exit });
  return { channel, exit, close, done, release: () => release() };
}

describe("runBridgeHost", () => {
  it("relaie à la coque l'écoute, le code d'appairage, les pages reliées et la session expirée", async () => {
    const { channel, done } = setup();
    await done;
    expect(channel.sent).toEqual([
      { type: "listening", host: "127.0.0.1", port: 4317 },
      { type: "pairing-code", code: "ABC123", expiresAt: 42 },
      { type: "pairing-locked", until: 99 },
      { type: "linked-pages", count: 2 },
      { type: "claude-session-expired" },
      { type: "log", level: "info", line: "ligne" },
      { type: "log", level: "error", line: "panne : cause" },
    ]);
  });

  it("signale l'échec du démarrage puis quitte en erreur", async () => {
    const { channel, exit, done } = setup({ failure: new Error("EADDRINUSE") });
    await done;
    expect(channel.sent).toEqual([{ type: "failed", message: "EADDRINUSE" }]);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("ferme proprement le serveur sur demande d'arrêt, annonce « stopped » puis quitte", async () => {
    const { channel, exit, close, done } = setup();
    await done;
    channel.receive({ type: "stop" });
    await flush();
    expect(close).toHaveBeenCalledTimes(1);
    expect(channel.sent.at(-1)).toEqual({ type: "stopped" });
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("une demande d'arrêt reçue pendant le démarrage est honorée dès que le serveur écoute", async () => {
    const { channel, exit, close, done, release } = setup({ hold: true });
    channel.receive({ type: "stop" });
    await flush();
    expect(exit).not.toHaveBeenCalled();
    release();
    await done;
    await flush();
    expect(close).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("ignore un message invalide de la coque", async () => {
    const { channel, exit, close, done } = setup();
    await done;
    channel.receive({ type: "rm-rf" });
    channel.receive("stop");
    await flush();
    expect(close).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();
  });

  it("la coque disparue (canal fermé) vaut demande d'arrêt", async () => {
    const { channel, exit, close, done } = setup();
    await done;
    channel.close();
    await flush();
    expect(close).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("ne ferme qu'une fois même si l'arrêt est demandé deux fois", async () => {
    const { channel, close, done } = setup();
    await done;
    channel.receive({ type: "stop" });
    channel.receive({ type: "stop" });
    await flush();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("signale l'échec de la fermeture puis quitte en erreur", async () => {
    const { channel, exit, done } = setup({ closeFailure: new Error("fermeture impossible") });
    await done;
    channel.receive({ type: "stop" });
    await flush();
    expect(channel.sent.at(-1)).toEqual({ type: "failed", message: "fermeture impossible" });
    expect(exit).toHaveBeenCalledWith(1);
  });
});
