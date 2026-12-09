import { describe, expect, it } from "vitest";
import { statusOf } from "../domain/shell-state";
import {
  FakeBridgeProcess,
  FakeConsentPresenter,
  FakeLogger,
  InMemorySettingsStore,
  ManualScheduler,
} from "../testing/fakes";
import { BridgeSupervisor } from "./bridge-supervisor";
import { ShellStore } from "./shell-store";
import { withWorkspaceRoot, DEFAULT_SHELL_SETTINGS } from "../domain/shell-settings";

const DOCUMENTS = "/home/ada/Documents";

function setup() {
  const bridge = new FakeBridgeProcess();
  const store = new ShellStore();
  const scheduler = new ManualScheduler();
  const logger = new FakeLogger();
  const supervisor = new BridgeSupervisor({
    bridge,
    store,
    scheduler,
    logger,
    webUrl: "http://localhost:3000/office",
    documentsDir: DOCUMENTS,
    stopTimeoutMs: 8000,
  });
  void new InMemorySettingsStore();
  return { bridge, store, scheduler, logger, supervisor };
}

describe("BridgeSupervisor : démarrage", () => {
  it("lance le bridge avec Documents comme racine par défaut et l'origine de l'app web", () => {
    const { bridge, store, supervisor } = setup();
    supervisor.start();
    expect(bridge.launches).toEqual([
      { workspaceRoot: DOCUMENTS, allowedOrigins: ["http://localhost:3000"] },
    ]);
    expect(store.getState().phase).toBe("starting");
  });

  it("transmet la racine choisie par l'utilisateur", () => {
    const { bridge, store, supervisor } = setup();
    store.setSettings(withWorkspaceRoot(DEFAULT_SHELL_SETTINGS, "/work/os"));
    supervisor.start();
    expect(bridge.launches[0]?.workspaceRoot).toBe("/work/os");
  });

  it("ne lance pas un second hôte quand un tourne déjà", () => {
    const { bridge, supervisor } = setup();
    supervisor.start();
    supervisor.start();
    expect(bridge.launches).toHaveLength(1);
  });

  it("passe en erreur si le processus ne peut pas être créé", () => {
    const { bridge, store, supervisor } = setup();
    bridge.launchError = new Error("binaire introuvable");
    supervisor.start();
    expect(statusOf(store.getState())).toEqual({ kind: "error", message: "binaire introuvable" });
  });
});

describe("BridgeSupervisor : messages de l'hôte", () => {
  it("écoute sur la boucle locale : le port est connu", () => {
    const { bridge, store, supervisor } = setup();
    supervisor.start();
    bridge.emit({ type: "listening", host: "127.0.0.1", port: 4317 });
    expect(store.getState()).toMatchObject({ phase: "listening", port: 4317 });
  });

  it("refuse un bridge qui n'écoute pas sur 127.0.0.1 : erreur et arrêt forcé", () => {
    const { bridge, store, supervisor } = setup();
    supervisor.start();
    bridge.emit({ type: "listening", host: "0.0.0.0", port: 4317 });
    expect(statusOf(store.getState())).toMatchObject({ kind: "error" });
    expect(bridge.kills).toBe(1);
  });

  it("relaie état, code d'appairage, verrouillage, pages reliées et session expirée", () => {
    const { bridge, store, supervisor } = setup();
    supervisor.start();
    bridge.emit({ type: "listening", host: "127.0.0.1", port: 4317 });
    bridge.emit({ type: "pairing-code", code: "ABC123", expiresAt: 5 });
    expect(store.getState().pairing).toEqual({ code: "ABC123", expiresAt: 5 });
    bridge.emit({ type: "pairing-locked", until: 9 });
    expect(store.getState().pairingLockedUntil).toBe(9);
    bridge.emit({ type: "linked-pages", count: 1 });
    expect(statusOf(store.getState())).toEqual({ kind: "linked", pages: 1 });
    bridge.emit({ type: "claude-session-expired" });
    expect(statusOf(store.getState())).toEqual({ kind: "claude-session-expired" });
  });

  it("une panne signalée par l'hôte passe en erreur", () => {
    const { bridge, store, supervisor } = setup();
    supervisor.start();
    bridge.emit({ type: "failed", message: "port 4317 occupé" });
    expect(statusOf(store.getState())).toEqual({ kind: "error", message: "port 4317 occupé" });
  });

  it("consigne les journaux de l'hôte", () => {
    const { bridge, logger, supervisor } = setup();
    supervisor.start();
    bridge.emit({ type: "log", level: "info", line: "bonjour" });
    bridge.emit({ type: "log", level: "error", line: "aïe" });
    expect(logger.infos).toContain("bonjour");
    expect(logger.errors).toContain("aïe");
  });

  it("ignore le message « stopped » (l'état suit la fin du processus)", () => {
    const { bridge, store, supervisor } = setup();
    supervisor.start();
    bridge.emit({ type: "stopped" });
    expect(store.getState().phase).toBe("starting");
  });
});

describe("BridgeSupervisor : fin du processus", () => {
  it("une sortie inattendue passe en erreur avec le code de sortie", () => {
    const { bridge, store, supervisor } = setup();
    supervisor.start();
    bridge.exit(3);
    expect(statusOf(store.getState())).toEqual({
      kind: "error",
      message: "Le bridge s'est arrêté de façon inattendue (code 3)",
    });
  });

  it("une sortie par signal est signalée comme telle", () => {
    const { bridge, store, supervisor } = setup();
    supervisor.start();
    bridge.exit(null);
    expect(statusOf(store.getState())).toMatchObject({
      kind: "error",
      message: "Le bridge s'est arrêté de façon inattendue (signal)",
    });
  });

  it("la panne déjà signalée par l'hôte n'est pas écrasée par sa sortie", () => {
    const { bridge, store, supervisor } = setup();
    supervisor.start();
    bridge.emit({ type: "failed", message: "port 4317 occupé" });
    bridge.exit(1);
    expect(statusOf(store.getState())).toEqual({ kind: "error", message: "port 4317 occupé" });
  });
});

describe("BridgeSupervisor : arrêt propre", () => {
  it("demande l'arrêt propre et attend la fin du processus", async () => {
    const { bridge, store, supervisor } = setup();
    supervisor.start();
    bridge.emit({ type: "listening", host: "127.0.0.1", port: 4317 });
    await supervisor.stop();
    expect(bridge.stopRequests).toBe(1);
    expect(bridge.kills).toBe(0);
    expect(store.getState().phase).toBe("stopped");
  });

  it("passe par l'état « arrêt en cours » tant que l'hôte n'a pas quitté", async () => {
    const { bridge, store, supervisor } = setup();
    bridge.exitOnStop = false;
    supervisor.start();
    const stopping = supervisor.stop();
    expect(store.getState().phase).toBe("stopping");
    bridge.exit(0);
    await stopping;
    expect(store.getState().phase).toBe("stopped");
  });

  it("force l'arrêt au bout du délai maximal si l'hôte ne quitte pas", async () => {
    const { bridge, store, scheduler, supervisor } = setup();
    bridge.exitOnStop = false;
    supervisor.start();
    const stopping = supervisor.stop();
    expect(scheduler.pendingDelays).toEqual([8000]);
    expect(bridge.kills).toBe(0);
    scheduler.fireAll();
    await stopping;
    expect(bridge.kills).toBe(1);
    expect(store.getState().phase).toBe("stopped");
  });

  it("annule le délai quand l'arrêt est propre", async () => {
    const { scheduler, supervisor } = setup();
    supervisor.start();
    await supervisor.stop();
    expect(scheduler.pendingDelays).toEqual([]);
  });

  it("n'a rien à arrêter quand aucun hôte ne tourne", async () => {
    const { bridge, store, supervisor } = setup();
    await supervisor.stop();
    expect(bridge.stopRequests).toBe(0);
    expect(store.getState().phase).toBe("stopped");
  });

  it("une panne reste visible après l'arrêt d'un hôte déjà tombé", async () => {
    const { bridge, store, supervisor } = setup();
    supervisor.start();
    bridge.emit({ type: "failed", message: "boum" });
    bridge.exit(1);
    await supervisor.stop();
    expect(statusOf(store.getState())).toEqual({ kind: "error", message: "boum" });
  });
});

/** Laisse les continuations de promesses s'exécuter. */
const tick = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe("BridgeSupervisor : redémarrage après arrêt forcé", () => {
  it("attend la fin réelle du processus tué avant de relancer", async () => {
    const { bridge, scheduler, supervisor } = setup();
    bridge.exitOnStop = false;
    bridge.exitOnKill = false;
    supervisor.start();
    const restarting = supervisor.restart();
    scheduler.fireAll(); // délai de l'arrêt propre écoulé : arrêt forcé
    await tick();
    expect(bridge.kills).toBe(1);
    expect(bridge.launches).toHaveLength(1); // le processus tué n'est pas encore sorti
    bridge.exit(null);
    await restarting;
    expect(bridge.launches).toHaveLength(2);
  });

  it("ne reste pas bloqué si le processus tué ne sort jamais", async () => {
    const { bridge, store, scheduler, supervisor } = setup();
    bridge.exitOnStop = false;
    bridge.exitOnKill = false;
    supervisor.start();
    const stopping = supervisor.stop();
    scheduler.fireAll(); // arrêt propre trop long : arrêt forcé
    await tick();
    scheduler.fireAll(); // garde-fou après l'arrêt forcé
    await stopping;
    expect(store.getState().phase).toBe("stopped");
  });
});

describe("BridgeSupervisor : redémarrage", () => {
  it("arrête proprement puis relance avec la nouvelle racine", async () => {
    const { bridge, store, supervisor } = setup();
    supervisor.start();
    store.setSettings(withWorkspaceRoot(DEFAULT_SHELL_SETTINGS, "/work/os"));
    await supervisor.restart();
    expect(bridge.stopRequests).toBe(1);
    expect(bridge.launches.map((l) => l.workspaceRoot)).toEqual([DOCUMENTS, "/work/os"]);
    expect(store.getState().phase).toBe("starting");
  });
});

describe("BridgeSupervisor : code de lien (#80)", () => {
  const listening = (bridge: FakeBridgeProcess, supervisor: BridgeSupervisor) => {
    supervisor.start();
    bridge.emit({ type: "listening", host: "127.0.0.1", port: 4317 });
  };

  it("demande un code à l'hôte et rend le code avec le port d'écoute", async () => {
    const { bridge, supervisor } = setup();
    listening(bridge, supervisor);
    const pending = supervisor.issueLinkCode();
    expect(bridge.linkCodeRequests).toHaveLength(1);
    bridge.emit({
      type: "link-code",
      requestId: bridge.linkCodeRequests[0]!,
      code: "K7M4QX",
      expiresAt: 9,
    });
    expect(await pending).toEqual({ kind: "issued", code: "K7M4QX", expiresAt: 9, port: 4317 });
  });

  it("indisponible, sans rien demander, quand le bridge n'écoute pas", async () => {
    const { bridge, supervisor } = setup();
    expect(await supervisor.issueLinkCode()).toEqual({ kind: "unavailable" });
    supervisor.start();
    expect(await supervisor.issueLinkCode()).toEqual({ kind: "unavailable" });
    expect(bridge.linkCodeRequests).toEqual([]);
  });

  it("indisponible quand l'hôte refuse (verrouillage)", async () => {
    const { bridge, supervisor } = setup();
    listening(bridge, supervisor);
    const pending = supervisor.issueLinkCode();
    bridge.emit({
      type: "link-code-refused",
      requestId: bridge.linkCodeRequests[0]!,
      lockedUntil: 99,
    });
    expect(await pending).toEqual({ kind: "unavailable" });
  });

  it("indisponible après 2 s sans réponse, et une réponse tardive est ignorée", async () => {
    const { bridge, scheduler, supervisor } = setup();
    listening(bridge, supervisor);
    const pending = supervisor.issueLinkCode();
    expect(scheduler.pendingDelays).toEqual([2_000]);
    scheduler.fireAll();
    expect(await pending).toEqual({ kind: "unavailable" });
    expect(() =>
      bridge.emit({
        type: "link-code",
        requestId: bridge.linkCodeRequests[0]!,
        code: "K7M4QX",
        expiresAt: 9,
      }),
    ).not.toThrow();
  });

  it("annule la minuterie dès la réponse", async () => {
    const { bridge, scheduler, supervisor } = setup();
    listening(bridge, supervisor);
    const pending = supervisor.issueLinkCode();
    bridge.emit({
      type: "link-code",
      requestId: bridge.linkCodeRequests[0]!,
      code: "K7M4QX",
      expiresAt: 9,
    });
    await pending;
    expect(scheduler.pendingDelays).toEqual([]);
  });

  it("apparie les réponses par requestId : un requestId inconnu est ignoré", async () => {
    const { bridge, supervisor } = setup();
    listening(bridge, supervisor);
    const first = supervisor.issueLinkCode();
    const second = supervisor.issueLinkCode();
    const [a, b] = bridge.linkCodeRequests as [number, number];
    expect(a).not.toBe(b);
    bridge.emit({ type: "link-code", requestId: 999, code: "ZZZZZZ", expiresAt: 1 });
    bridge.emit({ type: "link-code", requestId: b, code: "BBBBBB", expiresAt: 2 });
    bridge.emit({ type: "link-code", requestId: a, code: "AAAAAA", expiresAt: 1 });
    expect(await first).toMatchObject({ kind: "issued", code: "AAAAAA" });
    expect(await second).toMatchObject({ kind: "issued", code: "BBBBBB" });
  });

  it("indisponible si le processus s'arrête avant la réponse", async () => {
    const { bridge, supervisor } = setup();
    listening(bridge, supervisor);
    const pending = supervisor.issueLinkCode();
    bridge.exit(1);
    expect(await pending).toEqual({ kind: "unavailable" });
  });

  it("ne consigne jamais le code de lien", async () => {
    const { bridge, logger, supervisor } = setup();
    listening(bridge, supervisor);
    const pending = supervisor.issueLinkCode();
    bridge.emit({
      type: "link-code",
      requestId: bridge.linkCodeRequests[0]!,
      code: "K7M4QX",
      expiresAt: 9,
    });
    await pending;
    expect(JSON.stringify([logger.infos, logger.errors])).not.toContain("K7M4QX");
  });
});

describe("BridgeSupervisor : accord local (#156)", () => {
  const SECRET = "SUPER-SECRET-VALUE-123";
  const prompt = {
    title: "Demande de liaison de l'outil « Slack »",
    lines: ["  Origine : http://localhost:3000"],
    warnings: [],
    collects: "access_key" as const,
  };
  /** Laisse les promesses déjà résolues se dérouler (microtâches). */
  const flush = async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  };

  function withConsent() {
    const presenter = new FakeConsentPresenter();
    const bridge = new FakeBridgeProcess();
    const logger = new FakeLogger();
    const supervisor = new BridgeSupervisor({
      bridge,
      store: new ShellStore(),
      scheduler: new ManualScheduler(),
      logger,
      webUrl: "http://localhost:3000/office",
      documentsDir: DOCUMENTS,
      stopTimeoutMs: 8000,
      consent: presenter,
    });
    supervisor.start();
    return { presenter, bridge, logger };
  }

  it("affiche la demande de l'hôte puis lui renvoie la réponse, clé comprise, sans la journaliser", async () => {
    const { presenter, bridge, logger } = withConsent();
    bridge.emit({ type: "consent-request", requestId: 6, prompt });
    expect(presenter.prompts).toEqual([prompt]);
    const decision = {
      approved: true as const,
      credential: {
        kind: "headers" as const,
        headers: { Authorization: `Bearer ${SECRET}` },
      },
    };
    presenter.answer(decision);
    await flush();
    expect(bridge.consentAnswers).toEqual([{ requestId: 6, decision }]);
    expect(JSON.stringify([logger.infos, logger.errors])).not.toContain(SECRET);
  });

  it("l'annulation de l'hôte ferme l'affichage", () => {
    const { presenter, bridge } = withConsent();
    bridge.emit({ type: "consent-request", requestId: 6, prompt });
    bridge.emit({ type: "consent-cancel", requestId: 6 });
    expect(presenter.signals[0]?.aborted).toBe(true);
  });

  it("la fin de l'hôte ferme l'affichage et ne répond à personne", async () => {
    const { presenter, bridge } = withConsent();
    bridge.emit({ type: "consent-request", requestId: 6, prompt });
    bridge.exit(1);
    expect(presenter.signals[0]?.aborted).toBe(true);
    await flush();
    expect(bridge.consentAnswers).toEqual([]);
  });

  it("sans affichage disponible, la demande est refusée", async () => {
    const { bridge } = setup();
    bridge.emit({ type: "consent-request", requestId: 1, prompt });
    await flush();
    expect(bridge.consentAnswers).toEqual([{ requestId: 1, decision: { approved: false } }]);
  });
});

describe("BridgeSupervisor : session Claude (#157)", () => {
  it("relaie le contrôle et le refus d'une clé API", () => {
    const { bridge, store, supervisor } = setup();
    supervisor.start();
    bridge.emit({ type: "listening", host: "127.0.0.1", port: 4317 });
    bridge.emit({ type: "claude-sign-in", status: "signed_out" });
    expect(statusOf(store.getState())).toEqual({ kind: "claude-signed-out" });
    bridge.emit({ type: "claude-sign-in", status: "subscription" });
    expect(statusOf(store.getState())).toEqual({ kind: "waiting" });
    bridge.emit({ type: "claude-api-key-rejected" });
    expect(statusOf(store.getState())).toEqual({ kind: "claude-api-key-rejected" });
  });

  it("demande un contrôle à l'hôte seulement s'il tourne", () => {
    const { bridge, supervisor } = setup();
    supervisor.checkClaudeSignIn();
    expect(bridge.signInChecks).toBe(0);
    supervisor.start();
    supervisor.checkClaudeSignIn();
    expect(bridge.signInChecks).toBe(1);
  });
});

describe("BridgeSupervisor : mise à jour de l'application (#155)", () => {
  it("transmet update-prepare et update-install au gestionnaire de mise à jour", () => {
    const { bridge, supervisor } = setup();
    const calls: string[] = [];
    supervisor.onUpdateRequest({
      prepare: (requestId) => calls.push(`prepare:${requestId}`),
      install: () => calls.push("install"),
    });
    supervisor.start();
    bridge.emit({ type: "update-prepare", requestId: 3 });
    bridge.emit({ type: "update-install" });
    expect(calls).toEqual(["prepare:3", "install"]);
  });

  it("sans gestionnaire : update-prepare reçoit un échec immédiat, l'hôte n'attend pas", () => {
    const { bridge, supervisor } = setup();
    supervisor.start();
    bridge.emit({ type: "update-prepare", requestId: 5 });
    bridge.emit({ type: "update-install" });
    expect(bridge.updatePrepared).toEqual([{ requestId: 5, result: { kind: "failed" } }]);
  });
});

describe("BridgeSupervisor : agents au travail (#81)", () => {
  it("aucun hôte ne tourne : aucun agent ne travaille, sans rien demander", async () => {
    const { bridge, supervisor } = setup();
    expect(await supervisor.runningAgents()).toBe(0);
    expect(bridge.runningAgentsRequests).toEqual([]);
  });

  it("demande le nombre à l'hôte et rend sa réponse, appariée par requestId", async () => {
    const { bridge, scheduler, supervisor } = setup();
    supervisor.start();
    const first = supervisor.runningAgents();
    const second = supervisor.runningAgents();
    const [a, b] = bridge.runningAgentsRequests;
    bridge.emit({ type: "running-agents", requestId: 999, count: 7 });
    bridge.emit({ type: "running-agents", requestId: b!, count: 1 });
    bridge.emit({ type: "running-agents", requestId: a!, count: 2 });
    expect(await first).toBe(2);
    expect(await second).toBe(1);
    expect(scheduler.pendingDelays).toEqual([]);
  });

  it("inconnu (null) après 2 s sans réponse", async () => {
    const { bridge, scheduler, supervisor } = setup();
    supervisor.start();
    const pending = supervisor.runningAgents();
    expect(scheduler.pendingDelays).toEqual([2_000]);
    scheduler.fireAll();
    expect(await pending).toBeNull();
    expect(() =>
      bridge.emit({
        type: "running-agents",
        requestId: bridge.runningAgentsRequests[0]!,
        count: 0,
      }),
    ).not.toThrow();
  });

  it("le processus s'arrête avant de répondre : plus aucun agent ne travaille", async () => {
    const { bridge, supervisor } = setup();
    supervisor.start();
    const pending = supervisor.runningAgents();
    bridge.exit(1);
    expect(await pending).toBe(0);
  });
});
