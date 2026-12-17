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

type LinkResult = { code: string; expiresAt: number } | { lockedUntil: number };

function setup(
  start?: Partial<{
    failure: Error;
    closeFailure: Error;
    hold: boolean;
    link: LinkResult;
    linkFailure: Error;
    signIn: Array<"subscription" | "api_key" | "external" | "signed_out" | "unknown">;
    runningAgents: number;
  }>,
) {
  const channel = new FakeChannel();
  const exit = vi.fn();
  const close = vi.fn(async () => {
    if (start?.closeFailure) throw start.closeFailure;
  });
  let release: () => void = () => {};
  let issuer: ReturnType<typeof vi.fn> | undefined;
  let startOptions: Parameters<StartBridge>[0] | undefined;
  const startBridge: StartBridge = async (options) => {
    startOptions = options;
    if (start?.hold) await new Promise<void>((resolve) => (release = resolve));
    if (start?.failure) throw start.failure;
    const server = {
      host: "127.0.0.1",
      port: 4317,
      token: "t",
      broadcast: () => {},
      sendTo: () => {},
      isCongested: () => false,
      agentActionConnections: () => [],
      close,
    };
    const config = { host: "127.0.0.1" } as never;
    options.onListening?.(server, config);
    options.pairingDisplay?.show({ code: "ABC123", expiresAt: 42 });
    options.pairingDisplay?.showLocked(99);
    options.onLinkedConnectionsChange?.(2);
    options.onAuthenticationExpired?.();
    options.logger?.info("ligne");
    options.logger?.error("panne", new Error("cause"));
    const issueLinkCode = vi.fn((): LinkResult => {
      if (start?.linkFailure) throw start.linkFailure;
      return start?.link ?? { code: "K7M4QX", expiresAt: 77 };
    });
    issuer = issueLinkCode;
    const answers = start?.signIn ?? ["subscription"];
    let checks = 0;
    const checkClaudeSignIn = vi.fn(async () => answers[Math.min(checks++, answers.length - 1)]!);
    const runningAgents = () => start?.runningAgents ?? 0;
    return { server, config, issueLinkCode, checkClaudeSignIn, runningAgents };
  };
  const intervals: Array<{ ms: number; task: () => void; cancelled: boolean }> = [];
  const every = (ms: number, task: () => void) => {
    const entry = { ms, task, cancelled: false };
    intervals.push(entry);
    return () => void (entry.cancelled = true);
  };
  const done = runBridgeHost(channel, { start: startBridge, exit, every });
  return {
    channel,
    exit,
    close,
    done,
    release: () => release(),
    issuer: () => issuer,
    intervals,
    options: () => startOptions,
  };
}

describe("runBridgeHost", () => {
  it("relaie à la coque l'écoute, le code d'appairage, les pages reliées et la session expirée", async () => {
    const { channel, done } = setup();
    await done;
    expect(channel.sent.filter((m) => m.type !== "claude-sign-in")).toEqual([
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

  describe("agents au travail (#81)", () => {
    it("répond à query-running-agents par le nombre d'agents au travail, avec le même requestId", async () => {
      const { channel, done } = setup({ runningAgents: 2 });
      await done;
      channel.receive({ type: "query-running-agents", requestId: 4 });
      await flush();
      expect(channel.sent.at(-1)).toEqual({ type: "running-agents", requestId: 4, count: 2 });
    });

    it("avant la fin du démarrage, aucun agent ne travaille encore : 0", async () => {
      const { channel, done, release } = setup({ hold: true, runningAgents: 3 });
      channel.receive({ type: "query-running-agents", requestId: 1 });
      await flush();
      expect(channel.sent).toEqual([{ type: "running-agents", requestId: 1, count: 0 }]);
      release();
      await done;
    });
  });

  describe("code de lien (#80)", () => {
    it("répond à issue-link-code par le code émis, avec le même requestId", async () => {
      const { channel, done, issuer } = setup();
      await done;
      channel.receive({ type: "issue-link-code", requestId: 5 });
      await flush();
      expect(channel.sent.at(-1)).toEqual({
        type: "link-code",
        requestId: 5,
        code: "K7M4QX",
        expiresAt: 77,
      });
      expect(issuer()).toHaveBeenCalledTimes(1);
    });

    it("refuse avec lockedUntil pendant un verrouillage", async () => {
      const { channel, done } = setup({ link: { lockedUntil: 1234 } });
      await done;
      channel.receive({ type: "issue-link-code", requestId: 1 });
      await flush();
      expect(channel.sent.at(-1)).toEqual({
        type: "link-code-refused",
        requestId: 1,
        lockedUntil: 1234,
      });
    });

    it("refuse avec lockedUntil nul avant la fin du démarrage", async () => {
      const { channel, done, release } = setup({ hold: true });
      channel.receive({ type: "issue-link-code", requestId: 2 });
      await flush();
      expect(channel.sent).toEqual([
        { type: "link-code-refused", requestId: 2, lockedUntil: null },
      ]);
      release();
      await done;
    });

    it("refuse (sans planter) si l'émission échoue", async () => {
      const { channel, done, exit } = setup({ linkFailure: new Error("boum") });
      await done;
      channel.receive({ type: "issue-link-code", requestId: 3 });
      await flush();
      expect(channel.sent.at(-1)).toEqual({
        type: "link-code-refused",
        requestId: 3,
        lockedUntil: null,
      });
      expect(exit).not.toHaveBeenCalled();
    });

    it("ne journalise jamais le code", async () => {
      const { channel, done } = setup();
      await done;
      channel.receive({ type: "issue-link-code", requestId: 4 });
      await flush();
      const logs = channel.sent.filter((m) => m.type === "log");
      expect(JSON.stringify(logs)).not.toContain("K7M4QX");
    });

    it("ignore une demande mal formée", async () => {
      const { channel, done } = setup();
      await done;
      const before = channel.sent.length;
      channel.receive({ type: "issue-link-code" });
      channel.receive({ type: "issue-link-code", requestId: -1 });
      await flush();
      expect(channel.sent).toHaveLength(before);
    });
  });

  describe("accord local (#156)", () => {
    const SECRET = "SUPER-SECRET-VALUE-123";
    const prompt = {
      title: "Demande de liaison",
      lines: ["  Origine : http://localhost:3000"],
      warnings: [],
      collects: "access_key" as const,
    };

    it("fournit au bridge un accord local interactif qui relaie la demande à la coque", async () => {
      const { channel, done, options } = setup();
      await done;
      const consent = options()?.tools?.consent;
      expect(consent?.interactive).toBe(true);
      const decision = consent!.ask(prompt, new AbortController().signal);
      expect(channel.sent.at(-1)).toEqual({ type: "consent-request", requestId: 0, prompt });
      channel.receive({
        type: "consent-response",
        requestId: 0,
        decision: {
          approved: true,
          credential: { kind: "headers", headers: { Authorization: `Bearer ${SECRET}` } },
        },
      });
      await expect(decision).resolves.toEqual({
        approved: true,
        credential: { kind: "headers", headers: { Authorization: `Bearer ${SECRET}` } },
      });
    });

    it("ignore une réponse mal formée sans la journaliser : la demande reste ouverte", async () => {
      const { channel, done, options } = setup();
      await done;
      const decision = options()!.tools!.consent!.ask(prompt, new AbortController().signal);
      channel.receive({
        type: "consent-response",
        requestId: 0,
        decision: { approved: true, credential: { kind: "env", env: { "1BAD": SECRET } } },
      });
      channel.receive({ type: "consent-response", requestId: 0, decision: { approved: false } });
      await expect(decision).resolves.toEqual({ approved: false });
      expect(JSON.stringify(channel.sent)).not.toContain(SECRET);
    });

    it("l'arrêt du bridge (signal) annule la demande ouverte côté coque", async () => {
      const { channel, done, options } = setup();
      await done;
      const controller = new AbortController();
      const decision = options()!.tools!.consent!.ask(prompt, controller.signal);
      controller.abort();
      await expect(decision).resolves.toEqual({ approved: false });
      expect(channel.sent.at(-1)).toEqual({ type: "consent-cancel", requestId: 0 });
    });
  });
});

describe("runBridgeHost : session Claude (#157)", () => {
  const signIns = (channel: FakeChannel) => channel.sent.filter((m) => m.type === "claude-sign-in");

  it("contrôle au démarrage puis toutes les 30 min, et l'envoie à la coque", async () => {
    const { channel, done, intervals } = setup({ signIn: ["signed_out", "subscription"] });
    await done;
    await flush();
    expect(signIns(channel)).toEqual([{ type: "claude-sign-in", status: "signed_out" }]);
    expect(intervals.map((i) => i.ms)).toEqual([30 * 60_000]);
    intervals[0]!.task();
    await flush();
    expect(signIns(channel)).toEqual([
      { type: "claude-sign-in", status: "signed_out" },
      { type: "claude-sign-in", status: "subscription" },
    ]);
  });

  it("contrôle à la demande de la coque ; un résultat inconnu n'est pas relayé", async () => {
    const { channel, done } = setup({ signIn: ["subscription", "unknown"] });
    await done;
    await flush();
    channel.receive({ type: "check-claude-sign-in" });
    await flush();
    expect(signIns(channel)).toHaveLength(1);
  });

  it("refus du SDK avec une clé API : « clé refusée », sans /login", async () => {
    const { channel, done, options } = setup({ signIn: ["api_key"] });
    await done;
    await flush();
    channel.sent.length = 0;
    options()?.onAuthenticationExpired?.();
    expect(channel.sent).toEqual([{ type: "claude-api-key-rejected" }]);
  });

  it("arrête les contrôles périodiques à l'arrêt", async () => {
    const { channel, done, intervals } = setup();
    await done;
    channel.receive({ type: "stop" });
    await flush();
    expect(intervals[0]!.cancelled).toBe(true);
  });
});

describe("runBridgeHost : mise à jour de l'application (#155)", () => {
  it("lance le bridge en mode « desktop » avec un programme de mise à jour", async () => {
    const { done, options } = setup();
    await done;
    expect(options()?.launchMode).toBe("desktop");
    expect(options()?.updater).toBeDefined();
  });

  it("le programme de mise à jour passe par la coque : update-prepare, progression, résultat", async () => {
    const { channel, done, options } = setup();
    await done;
    const seen: number[] = [];
    const result = options()!.updater!.prepare((percent) => seen.push(percent));
    const request = channel.sent.find((m) => m.type === "update-prepare");
    expect(request).toEqual({ type: "update-prepare", requestId: expect.any(Number) });
    const requestId = (request as { requestId: number }).requestId;
    channel.receive({ type: "update-progress", requestId, percent: 42 });
    channel.receive({
      type: "update-prepared",
      requestId,
      result: { kind: "ready", version: "2.0.0" },
    });
    expect(await result).toEqual({ kind: "ready", version: "2.0.0" });
    expect(seen).toEqual([42]);
  });

  it("install demande l'installation à la coque", async () => {
    const { channel, done, options } = setup();
    await done;
    await options()!.updater!.install();
    expect(channel.sent).toContainEqual({ type: "update-install" });
  });

  it("ignore une progression ou un résultat invalide de la coque", async () => {
    const { channel, done, options } = setup();
    await done;
    const result = options()!.updater!.prepare(() => {});
    channel.receive({ type: "update-prepared", requestId: 0, result: { kind: "ready" } });
    channel.receive({ type: "update-progress", requestId: 0, percent: 500 });
    channel.receive({ type: "update-prepared", requestId: 0, result: { kind: "up_to_date" } });
    expect(await result).toEqual({ kind: "up_to_date" });
  });
});
