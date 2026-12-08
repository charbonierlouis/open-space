import { describe, expect, it } from "vitest";
import { FakeAppUpdater, FakeBridgeProcess, FakeLogger } from "../testing/fakes";
import { UpdateApp } from "./update-app";

function setup() {
  const updater = new FakeAppUpdater();
  const bridge = new FakeBridgeProcess();
  const logger = new FakeLogger();
  let stopFailure: Error | null = null;
  const restarts: string[] = [];
  const update = new UpdateApp({
    updater,
    restartBridge: () => restarts.push("start"),
    bridge,
    logger,
    stopBridge: async () => {
      updater.journal.push("stopBridge");
      if (stopFailure) throw stopFailure;
    },
  });
  return { update, updater, bridge, logger, restarts, failStop: (e: Error) => (stopFailure = e) };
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
