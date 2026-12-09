import { describe, expect, it } from "vitest";
import {
  FakeAppUpdater,
  FakeBridgeProcess,
  FakeLogger,
  FakeNotifier,
  ManualScheduler,
} from "../testing/fakes";
import { ShellStore } from "./shell-store";
import { UPDATE_CHECK_INTERVAL_MS, UPDATE_FIRST_CHECK_DELAY_MS, UpdateApp } from "./update-app";

function setup() {
  const updater = new FakeAppUpdater();
  const bridge = new FakeBridgeProcess();
  const logger = new FakeLogger();
  let stopFailure: Error | null = null;
  const restarts: string[] = [];
  const store = new ShellStore();
  const notifier = new FakeNotifier();
  const scheduler = new ManualScheduler();
  const agents: { count: number | null; asked: number } = { count: 0, asked: 0 };
  const update = new UpdateApp({
    store,
    notifier,
    scheduler,
    runningAgents: async () => {
      agents.asked += 1;
      return agents.count;
    },
    updater,
    restartBridge: () => restarts.push("start"),
    bridge,
    logger,
    stopBridge: async () => {
      updater.journal.push("stopBridge");
      if (stopFailure) throw stopFailure;
    },
  });
  return {
    update,
    updater,
    bridge,
    logger,
    restarts,
    store,
    notifier,
    scheduler,
    agents,
    failStop: (e: Error) => (stopFailure = e),
  };
}

describe("UpdateApp : préparation", () => {
  it("relaie la progression puis le résultat à l'hôte, avec le requestId de la demande", async () => {
    const { update, updater, bridge } = setup();
    updater.during = (onProgress) => {
      onProgress(10);
      onProgress(100);
    };
    await update.prepare(7);
    expect(bridge.updateProgress).toEqual([
      { requestId: 7, percent: 10 },
      { requestId: 7, percent: 100 },
    ]);
    expect(bridge.updatePrepared).toEqual([
      { requestId: 7, result: { kind: "ready", version: "1.2.3" } },
    ]);
  });

  it("déjà à jour : le résultat est relayé", async () => {
    const { update, updater, bridge } = setup();
    updater.outcome = { kind: "up_to_date" };
    await update.prepare(1);
    expect(bridge.updatePrepared).toEqual([{ requestId: 1, result: { kind: "up_to_date" } }]);
  });

  it("une exception du programme de mise à jour : failed, journalisé, jamais de plantage", async () => {
    const { update, updater, bridge, logger } = setup();
    updater.outcome = new Error("réseau coupé");
    await update.prepare(2);
    expect(bridge.updatePrepared).toEqual([{ requestId: 2, result: { kind: "failed" } }]);
    expect(logger.errors.join("\n")).toContain("réseau coupé");
  });

  it("une seconde préparation pendant la première : failed pour la seconde, une seule recherche", async () => {
    const { update, updater, bridge } = setup();
    let release: () => void = () => {};
    updater.during = () => new Promise<void>((resolve) => (release = resolve));
    const first = update.prepare(1);
    await update.prepare(2);
    expect(bridge.updatePrepared).toEqual([{ requestId: 2, result: { kind: "failed" } }]);
    release();
    await first;
    expect(updater.prepares).toBe(1);
    expect(bridge.updatePrepared.at(-1)).toEqual({
      requestId: 1,
      result: { kind: "ready", version: "1.2.3" },
    });
  });
});

describe("UpdateApp : installation", () => {
  it("arrête le bridge proprement (comme Quitter), puis installe et redémarre", async () => {
    const { update, updater } = setup();
    await update.prepare(1);
    await update.install();
    expect(updater.journal).toEqual(["stopBridge", "quitAndInstall"]);
  });

  it("sans mise à jour préparée : rien n'est arrêté ni installé", async () => {
    const { update, updater } = setup();
    await update.install();
    expect(updater.journal).toEqual([]);
    expect(updater.installs).toBe(0);
  });

  it("après un résultat à jour ou en échec : rien n'est installé", async () => {
    const { update, updater } = setup();
    updater.outcome = { kind: "up_to_date" };
    await update.prepare(1);
    updater.outcome = { kind: "failed" };
    await update.prepare(2);
    await update.install();
    expect(updater.installs).toBe(0);
  });

  it("l'arrêt du bridge échoue : journalisé, l'installation a lieu quand même", async () => {
    const { update, updater, logger, failStop } = setup();
    failStop(new Error("arrêt impossible"));
    await update.prepare(1);
    await update.install();
    expect(logger.errors.join("\n")).toContain("arrêt impossible");
    expect(updater.installs).toBe(1);
  });

  it("l'installation échoue : journalisé, sans plantage", async () => {
    const { update, updater, logger } = setup();
    updater.installError = new Error("installeur absent");
    await update.prepare(1);
    await update.install();
    expect(logger.errors.join("\n")).toContain("installeur absent");
  });

  it("une seule installation, même demandée deux fois", async () => {
    const { update, updater } = setup();
    await update.prepare(1);
    await Promise.all([update.install(), update.install()]);
    expect(updater.installs).toBe(1);
  });
});

describe("UpdateApp : installation en cours et échec (#155)", () => {
  it("une préparation demandée pendant l'installation est refusée sans relancer la recherche", async () => {
    const { update, updater, bridge } = setup();
    await update.prepare(1);
    await update.install();
    await update.prepare(2);
    expect(updater.prepares).toBe(1);
    expect(bridge.updatePrepared.at(-1)).toEqual({ requestId: 2, result: { kind: "failed" } });
  });

  it("quitAndInstall échoue après l'arrêt : le bridge est relancé, l'erreur journalisée, une nouvelle tentative est possible", async () => {
    const { update, updater, logger, restarts } = setup();
    updater.installError = new Error("installeur absent");
    await update.prepare(1);
    await update.install();
    expect(logger.errors.join("\n")).toContain("installeur absent");
    expect(restarts).toEqual(["start"]);
    // Nouvelle tentative : préparation puis installation repartent.
    updater.installError = null;
    await update.prepare(2);
    await update.install();
    expect(updater.prepares).toBe(2);
    expect(updater.installs).toBe(2);
    expect(restarts).toEqual(["start"]);
  });
});

/** Laisse s'exécuter les promesses en attente (vérification lancée par une minuterie). */
const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

describe("UpdateApp : vérification périodique (#81)", () => {
  it("première vérification peu après le démarrage, puis à intervalle régulier", async () => {
    const { update, updater, scheduler } = setup();
    updater.outcome = { kind: "up_to_date" };
    update.startPeriodicChecks();
    expect(scheduler.pendingDelays).toEqual([UPDATE_FIRST_CHECK_DELAY_MS]);
    expect(updater.prepares).toBe(0);
    scheduler.fireAll();
    await flush();
    expect(updater.prepares).toBe(1);
    expect(scheduler.pendingDelays).toEqual([UPDATE_CHECK_INTERVAL_MS]);
    scheduler.fireAll();
    await flush();
    expect(updater.prepares).toBe(2);
    expect(UPDATE_CHECK_INTERVAL_MS).toBeGreaterThanOrEqual(60 * 60_000);
  });

  it("mise à jour téléchargée : menu et notification « Une mise à jour est prête — redémarrer », une seule fois", async () => {
    const { update, updater, scheduler, store, notifier } = setup();
    update.startPeriodicChecks();
    scheduler.fireAll();
    await flush();
    expect(store.getState().updateReady).toBe("1.2.3");
    expect(notifier.shown).toHaveLength(1);
    expect(notifier.shown[0]!.title).toBe("Une mise à jour est prête — redémarrer");
    expect(notifier.shown[0]!.body).toContain("1.2.3");
    // Une fois prête, plus de nouvelle recherche ni de nouvelle notification.
    scheduler.fireAll();
    await flush();
    expect(updater.prepares).toBe(1);
    expect(notifier.shown).toHaveLength(1);
  });

  it("un échec de la vérification est journalisé et la suivante reste programmée", async () => {
    const { update, updater, scheduler, logger, notifier } = setup();
    updater.outcome = new Error("réseau coupé");
    update.startPeriodicChecks();
    scheduler.fireAll();
    await flush();
    expect(logger.errors.join("\n")).toContain("réseau coupé");
    expect(notifier.shown).toEqual([]);
    expect(scheduler.pendingDelays).toEqual([UPDATE_CHECK_INTERVAL_MS]);
  });

  it("pas de vérification en parallèle d'une préparation demandée par le site", async () => {
    const { update, updater, scheduler } = setup();
    let release: () => void = () => {};
    updater.during = () => new Promise<void>((resolve) => (release = resolve));
    const fromSite = update.prepare(1);
    update.startPeriodicChecks();
    scheduler.fireAll();
    await flush();
    expect(updater.prepares).toBe(1);
    release();
    await fromSite;
  });

  it("une mise à jour préparée depuis le site apparaît aussi dans le menu", async () => {
    const { update, store } = setup();
    await update.prepare(1);
    expect(store.getState().updateReady).toBe("1.2.3");
  });
});

describe("UpdateApp : redémarrer pour mettre à jour (#81)", () => {
  async function ready() {
    const s = setup();
    s.update.startPeriodicChecks();
    s.scheduler.fireAll();
    await flush();
    s.notifier.shown.length = 0;
    return s;
  }

  it("aucun agent au travail : arrêt propre du bridge puis installation", async () => {
    const { update, updater, agents } = await ready();
    await update.restartToUpdate();
    expect(agents.asked).toBe(1);
    expect(updater.journal).toEqual(["stopBridge", "quitAndInstall"]);
  });

  it("des agents travaillent : pas de redémarrage, l'utilisateur est prévenu", async () => {
    const { update, updater, agents, notifier, store } = await ready();
    agents.count = 2;
    await update.restartToUpdate();
    expect(updater.journal).toEqual([]);
    expect(notifier.shown).toHaveLength(1);
    expect(notifier.shown[0]!.body).toContain("2 agents");
    // La mise à jour reste prête : nouvel essai une fois les agents libres.
    expect(store.getState().updateReady).toBe("1.2.3");
    agents.count = 0;
    await update.restartToUpdate();
    expect(updater.installs).toBe(1);
  });

  it("un seul agent : message au singulier", async () => {
    const { update, agents, notifier } = await ready();
    agents.count = 1;
    await update.restartToUpdate();
    expect(notifier.shown[0]!.body).toContain("1 agent travaille");
  });

  it("nombre d'agents inconnu : pas de redémarrage, par prudence", async () => {
    const { update, updater, agents, notifier } = await ready();
    agents.count = null;
    await update.restartToUpdate();
    expect(updater.installs).toBe(0);
    expect(notifier.shown).toHaveLength(1);
  });

  it("rien de préparé : ne demande rien et n'installe rien", async () => {
    const { update, updater, agents } = setup();
    await update.restartToUpdate();
    expect(agents.asked).toBe(0);
    expect(updater.installs).toBe(0);
  });
});

describe("UpdateApp : préparation du site en échec (#81)", () => {
  it("une mise à jour prête puis une préparation du site en échec : plus d'entrée « redémarrer » inerte", async () => {
    const { update, updater, store, scheduler } = setup();
    update.startPeriodicChecks();
    scheduler.fireAll();
    await flush();
    expect(store.getState().updateReady).toBe("1.2.3");
    updater.outcome = { kind: "failed" };
    await update.prepare(4);
    expect(store.getState().updateReady).toBeNull();
    // La vérification suivante peut de nouveau télécharger.
    updater.outcome = { kind: "ready", version: "1.2.3" };
    scheduler.fireAll();
    await flush();
    expect(store.getState().updateReady).toBe("1.2.3");
  });

  it("une exception pendant la préparation du site efface aussi l'entrée", async () => {
    const { update, updater, store } = setup();
    await update.prepare(1);
    updater.outcome = new Error("réseau coupé");
    await update.prepare(2);
    expect(store.getState().updateReady).toBeNull();
  });
});
