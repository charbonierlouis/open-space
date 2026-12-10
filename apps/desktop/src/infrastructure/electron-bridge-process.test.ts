import { describe, expect, it } from "vitest";
import type { BridgeHostMessage } from "../application/ports/bridge-host-message";
import { FakeLogger } from "../testing/fakes";
import {
  ElectronBridgeProcess,
  type ForkFn,
  type ForkOptions,
  type UtilityProcessLike,
} from "./electron-bridge-process";

class FakeUtilityProcess implements UtilityProcessLike {
  readonly posted: unknown[] = [];
  kills = 0;
  private messageListener: (message: unknown) => void = () => {};
  private exitListener: (code: number) => void = () => {};
  private stdoutListener: (chunk: string) => void = () => {};
  private stderrListener: (chunk: string) => void = () => {};
  postMessage(message: unknown): void {
    this.posted.push(message);
  }
  kill(): boolean {
    this.kills += 1;
    return true;
  }
  onMessage(listener: (message: unknown) => void): void {
    this.messageListener = listener;
  }
  onExit(listener: (code: number) => void): void {
    this.exitListener = listener;
  }
  onError(listener: (detail: string) => void): void {
    this.errorListener = listener;
  }
  private errorListener: (detail: string) => void = () => {};
  fail(detail: string) {
    this.errorListener(detail);
  }
  onStdout(listener: (chunk: string) => void): void {
    this.stdoutListener = listener;
  }
  onStderr(listener: (chunk: string) => void): void {
    this.stderrListener = listener;
  }
  // Côté test : ce que l'hôte ferait.
  send(message: unknown) {
    this.messageListener(message);
  }
  exit(code: number) {
    this.exitListener(code);
  }
  out(chunk: string) {
    this.stdoutListener(chunk);
  }
  err(chunk: string) {
    this.stderrListener(chunk);
  }
}

function setup(
  baseEnv: Record<string, string | undefined> = { PATH: "/usr/bin" },
  claudeExecutable?: string,
  esbuildExecutable?: string,
) {
  const child = new FakeUtilityProcess();
  const forks: Array<{ modulePath: string; args: string[]; options: ForkOptions }> = [];
  const fork: ForkFn = (modulePath, args, options) => {
    forks.push({ modulePath, args, options });
    return child;
  };
  const logger = new FakeLogger();
  const process = new ElectronBridgeProcess({
    fork,
    hostPath: "/app/dist/bridge-host.js",
    baseEnv,
    logger,
    ...(claudeExecutable === undefined ? {} : { claudeExecutable }),
    ...(esbuildExecutable === undefined ? {} : { esbuildExecutable }),
  });
  const messages: BridgeHostMessage[] = [];
  const exits: Array<number | null> = [];
  process.onMessage((m) => messages.push(m));
  process.onExit((code) => exits.push(code));
  return { process, child, forks, logger, messages, exits };
}

const config = { workspaceRoot: "/work/os", allowedOrigins: ["http://localhost:3000"] };

describe("ElectronBridgeProcess — esbuild embarqué (#153)", () => {
  it("transmet le binaire d'esbuild hors asar par ESBUILD_BINARY_PATH", () => {
    const { process, forks } = setup(
      { PATH: "/usr/bin" },
      undefined,
      "/r/app.asar.unpacked/esbuild",
    );
    process.launch(config);
    expect(forks[0]!.options.env).toMatchObject({
      ESBUILD_BINARY_PATH: "/r/app.asar.unpacked/esbuild",
    });
  });

  it("sans binaire embarqué (développement) : l'environnement hérité est gardé", () => {
    const { process, forks } = setup({ PATH: "/usr/bin", ESBUILD_BINARY_PATH: "/mien" });
    process.launch(config);
    expect(forks[0]!.options.env).toMatchObject({ ESBUILD_BINARY_PATH: "/mien" });
  });
});

describe("ElectronBridgeProcess", () => {
  it("lance le script hôte dans un processus utilitaire avec la racine et les origins en environnement", () => {
    const { process, forks } = setup();
    process.launch(config);
    expect(forks).toHaveLength(1);
    expect(forks[0]?.modulePath).toBe("/app/dist/bridge-host.js");
    expect(forks[0]?.options.serviceName).toBe("open-space-bridge");
    expect(forks[0]?.options.env).toMatchObject({
      PATH: "/usr/bin",
      OPEN_SPACE_WORKSPACE_ROOT: "/work/os",
      OPEN_SPACE_ALLOWED_ORIGINS: "http://localhost:3000",
    });
    expect(process.isRunning()).toBe(true);
  });

  it("complète les origins déjà configurées au lieu de les écraser", () => {
    const { process, forks } = setup({ OPEN_SPACE_ALLOWED_ORIGINS: "https://app.example.com" });
    process.launch(config);
    expect(forks[0]?.options.env.OPEN_SPACE_ALLOWED_ORIGINS).toBe(
      "https://app.example.com,http://localhost:3000",
    );
  });

  it("transmet le binaire Claude embarqué (#81) à l'hôte, prioritaire sur l'environnement", () => {
    const { process, forks } = setup(
      { OPEN_SPACE_CLAUDE_EXECUTABLE: "/ailleurs/claude" },
      "/opt/Open Space/resources/claude/claude",
    );
    process.launch(config);
    expect(forks[0]?.options.env.OPEN_SPACE_CLAUDE_EXECUTABLE).toBe(
      "/opt/Open Space/resources/claude/claude",
    );
  });

  it("sans binaire embarqué (développement), l'environnement hérité est gardé tel quel", () => {
    const { process, forks } = setup({ PATH: "/usr/bin" });
    process.launch(config);
    expect(forks[0]?.options.env).not.toHaveProperty("OPEN_SPACE_CLAUDE_EXECUTABLE");
  });

  it("demande le nombre d'agents au travail par un message (requestId) (#81)", () => {
    const { process, child } = setup();
    process.launch(config);
    process.requestRunningAgents(3);
    expect(child.posted).toEqual([{ type: "query-running-agents", requestId: 3 }]);
  });

  it("refuse de lancer un second hôte tant que le premier tourne", () => {
    const { process } = setup();
    process.launch(config);
    expect(() => process.launch(config)).toThrow(/déjà/);
  });

  it("relaie les messages valides et écarte les autres (consignés)", () => {
    const { process, child, messages, logger } = setup();
    process.launch(config);
    child.send({ type: "listening", host: "127.0.0.1", port: 4317 });
    child.send({ type: "rm-rf" });
    child.send("n'importe quoi");
    expect(messages).toEqual([{ type: "listening", host: "127.0.0.1", port: 4317 }]);
    expect(logger.errors).toHaveLength(2);
  });

  it("demande l'arrêt propre par un message, sans tuer le processus", () => {
    const { process, child } = setup();
    process.launch(config);
    process.requestStop();
    expect(child.posted).toEqual([{ type: "stop" }]);
    expect(child.kills).toBe(0);
  });

  it("demande un code de lien par un message (requestId), sans rien d'autre", () => {
    const { process, child } = setup();
    process.launch(config);
    process.requestLinkCode(7);
    expect(child.posted).toEqual([{ type: "issue-link-code", requestId: 7 }]);
  });

  it("ne fait rien quand aucun processus ne tourne", () => {
    const { process } = setup();
    expect(() => process.requestLinkCode(1)).not.toThrow();
  });

  it("transmet les réponses de code de lien de l'hôte, sans les consigner", () => {
    const { process, child, logger } = setup();
    const messages: BridgeHostMessage[] = [];
    process.onMessage((m) => messages.push(m));
    process.launch(config);
    child.send({ type: "link-code", requestId: 1, code: "K7M4QX", expiresAt: 5 });
    expect(messages).toEqual([{ type: "link-code", requestId: 1, code: "K7M4QX", expiresAt: 5 }]);
    expect(JSON.stringify(logger)).not.toContain("K7M4QX");
  });

  it("l'arrêt forcé tue le processus", () => {
    const { process, child } = setup();
    process.launch(config);
    process.kill();
    expect(child.kills).toBe(1);
  });

  it("signale la fin du processus et permet de relancer", () => {
    const { process, child, exits } = setup();
    process.launch(config);
    child.exit(1);
    expect(exits).toEqual([1]);
    expect(process.isRunning()).toBe(false);
    expect(() => process.launch(config)).not.toThrow();
  });

  it("n'a rien à faire quand aucun hôte ne tourne", () => {
    const { process, child } = setup();
    process.requestStop();
    process.kill();
    expect(child.posted).toEqual([]);
    expect(child.kills).toBe(0);
  });

  it("consigne une erreur fatale du processus, sans changer l'état (la sortie le fera)", () => {
    const { process, child, logger, exits } = setup();
    process.launch(config);
    child.fail("FatalError : OOM");
    expect(logger.errors.join()).toContain("FatalError : OOM");
    expect(process.isRunning()).toBe(true);
    expect(exits).toEqual([]);
  });

  it("consigne la sortie standard et la sortie d'erreur de l'hôte", () => {
    const { process, child, logger } = setup();
    process.launch(config);
    child.out("une ligne\nune autre\n");
    child.err("une erreur\n");
    expect(logger.infos).toEqual(["[bridge] une ligne", "[bridge] une autre"]);
    expect(logger.errors).toEqual(["[bridge] une erreur"]);
  });

  describe("demande d'accord local invalide (#156)", () => {
    const SECRET = "SUPER-SECRET-VALUE-123";
    const invalid = {
      type: "consent-request",
      requestId: 5,
      prompt: { title: "x".repeat(10_000), lines: [SECRET], warnings: [], collects: "none" },
    };

    it("répond aussitôt par un refus (l'hôte n'attend pas 120 s) et n'en consigne pas le contenu", () => {
      const { process, child, logger, messages } = setup();
      process.launch(config);
      child.send(invalid);
      expect(messages).toEqual([]);
      expect(child.posted).toEqual([
        { type: "consent-response", requestId: 5, decision: { approved: false } },
      ]);
      expect(JSON.stringify(logger.errors)).not.toContain(SECRET);
    });

    it.each([
      ["sans requestId", { type: "consent-request", prompt: {} }],
      ["requestId négatif", { type: "consent-request", requestId: -1 }],
      ["requestId fractionnaire", { type: "consent-request", requestId: 1.5 }],
      ["autre type invalide", { type: "link-code", requestId: 1 }],
    ])("ne répond rien quand l'identifiant n'est pas lisible (%s)", (_n, raw) => {
      const { process, child } = setup();
      process.launch(config);
      child.send(raw);
      expect(child.posted).toEqual([]);
    });

    it("une demande valide n'est pas refusée par l'adapter", () => {
      const { process, child, messages } = setup();
      process.launch(config);
      child.send({
        type: "consent-request",
        requestId: 1,
        prompt: { title: "t", lines: [], warnings: [], collects: "none" },
      });
      expect(messages).toHaveLength(1);
      expect(child.posted).toEqual([]);
    });
  });
});

describe("ElectronBridgeProcess : mise à jour (#155)", () => {
  it("poste la progression et le résultat de la préparation à l'hôte", () => {
    const { process, child } = setup();
    process.launch({ workspaceRoot: "/w", allowedOrigins: [] });
    process.reportUpdateProgress(2, 40);
    process.reportUpdatePrepared(2, { kind: "ready", version: "1.2.3" });
    expect(child.posted).toEqual([
      { type: "update-progress", requestId: 2, percent: 40 },
      { type: "update-prepared", requestId: 2, result: { kind: "ready", version: "1.2.3" } },
    ]);
  });

  it("relaie update-prepare et update-install venus de l'hôte", () => {
    const { process, child } = setup();
    const received: BridgeHostMessage[] = [];
    process.onMessage((message) => received.push(message));
    process.launch({ workspaceRoot: "/w", allowedOrigins: [] });
    child.send({ type: "update-prepare", requestId: 1 });
    child.send({ type: "update-install" });
    child.send({ type: "update-install", url: "https://pirate" });
    expect(received).toEqual([
      { type: "update-prepare", requestId: 1 },
      { type: "update-install" },
    ]);
  });
});
