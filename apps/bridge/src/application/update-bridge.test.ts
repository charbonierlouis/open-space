import { describe, expect, it } from "vitest";
import type { UpdateStatus } from "../domain/update/update-status";
import { FakeLogger } from "../testing/fake-logger";
import type { BridgeUpdater, UpdatePreparation } from "./ports/bridge-updater";
import { UpdateBridge } from "./update-bridge";

/** Programme de mise à jour en mémoire : l'issue du téléchargement est décidée par le test. */
class FakeUpdater implements BridgeUpdater {
  prepares = 0;
  installs = 0;
  installError: Error | undefined;
  /** Appelée pendant `prepare` : le test y fait progresser le téléchargement. */
  during: (onProgress: (percent: number) => void) => void | Promise<void> = () => {};
  outcome: UpdatePreparation | Error = { kind: "ready", version: "1.2.3" };
  async prepare(onProgress: (percent: number) => void): Promise<UpdatePreparation> {
    this.prepares++;
    await this.during(onProgress);
    if (this.outcome instanceof Error) throw this.outcome;
    return this.outcome;
  }
  install(): Promise<void> {
    this.installs++;
    return this.installError ? Promise.reject(this.installError) : Promise.resolve();
  }
}

function setup(
  options: { updater?: FakeUpdater | null; launchMode?: "desktop" | "cli"; agents?: number } = {},
) {
  const updater = options.updater === null ? undefined : (options.updater ?? new FakeUpdater());
  const state = { agents: options.agents ?? 0 };
  const logger = new FakeLogger();
  const update = new UpdateBridge({
    updater,
    launchMode: options.launchMode ?? "desktop",
    runningAgents: () => state.agents,
    logger,
  });
  const run = async (force = false): Promise<UpdateStatus[]> => {
    const statuses: UpdateStatus[] = [];
    await update.execute(force, (status) => statuses.push(status));
    return statuses;
  };
  return { update, updater, state, run, logger };
}

describe("UpdateBridge", () => {
  it("sans programme de mise à jour : unsupported", async () => {
    expect(await setup({ updater: null }).run()).toEqual([{ state: "unsupported" }]);
  });

  it("en ligne de commande : unsupported, même avec un programme, sans rien préparer", async () => {
    const { run, updater } = setup({ launchMode: "cli" });
    expect(await run()).toEqual([{ state: "unsupported" }]);
    expect(updater?.prepares).toBe(0);
  });

  it("des agents travaillent sans force : busy avant tout téléchargement", async () => {
    const { run, updater } = setup({ agents: 2 });
    expect(await run()).toEqual([{ state: "busy", runningAgents: 2 }]);
    expect(updater?.prepares).toBe(0);
    expect(updater?.installs).toBe(0);
  });

  it("des agents travaillent avec force : la mise à jour se fait", async () => {
    const { run, updater } = setup({ agents: 2 });
    const statuses = await run(true);
    expect(statuses.at(-1)).toEqual({ state: "installing", version: "1.2.3" });
    expect(updater?.installs).toBe(1);
  });

  it("déjà à jour : checking puis up_to_date, sans installer", async () => {
    const updater = new FakeUpdater();
    updater.outcome = { kind: "up_to_date" };
    const { run } = setup({ updater });
    expect(await run()).toEqual([{ state: "checking" }, { state: "up_to_date" }]);
    expect(updater.installs).toBe(0);
  });

  it("mise à jour prête : checking, progression, installing avec la version, puis installation", async () => {
    const updater = new FakeUpdater();
    updater.during = (onProgress) => {
      onProgress(0);
      onProgress(40);
      onProgress(100);
    };
    const { run } = setup({ updater });
    expect(await run()).toEqual([
      { state: "checking" },
      { state: "downloading", percent: 0 },
      { state: "downloading", percent: 40 },
      { state: "downloading", percent: 100 },
      { state: "installing", version: "1.2.3" },
    ]);
    expect(updater.installs).toBe(1);
  });

  it("la progression est ramenée à un entier de 0 à 100 et les valeurs absurdes sont ignorées", async () => {
    const updater = new FakeUpdater();
    updater.during = (onProgress) => {
      onProgress(12.6);
      onProgress(-5);
      onProgress(250);
      onProgress(Number.NaN);
    };
    const statuses = await setup({ updater }).run();
    expect(statuses.filter((s) => s.state === "downloading")).toEqual([
      { state: "downloading", percent: 13 },
      { state: "downloading", percent: 0 },
      { state: "downloading", percent: 100 },
    ]);
  });

  it("un agent démarre pendant le téléchargement : busy avant l'installation, rien d'installé", async () => {
    const updater = new FakeUpdater();
    const { run, state } = setup({ updater });
    updater.during = () => {
      state.agents = 1;
    };
    const statuses = await run();
    expect(statuses.at(-1)).toEqual({ state: "busy", runningAgents: 1 });
    expect(statuses.some((s) => s.state === "installing")).toBe(false);
    expect(updater.installs).toBe(0);
  });

  it("un agent démarre pendant le téléchargement mais force : on installe quand même", async () => {
    const updater = new FakeUpdater();
    const { run, state } = setup({ updater });
    updater.during = () => {
      state.agents = 1;
    };
    expect((await run(true)).at(-1)).toEqual({ state: "installing", version: "1.2.3" });
    expect(updater.installs).toBe(1);
  });

  it("échec de la préparation (résultat ou exception) : failed, sans détail", async () => {
    const failing = new FakeUpdater();
    failing.outcome = { kind: "failed" };
    expect((await setup({ updater: failing }).run()).at(-1)).toEqual({ state: "failed" });

    const throwing = new FakeUpdater();
    throwing.outcome = new Error("réseau coupé");
    const { run, logger } = setup({ updater: throwing });
    expect((await run()).at(-1)).toEqual({ state: "failed" });
    expect(logger.errors.length).toBeGreaterThan(0);
  });

  it("échec de l'installation : failed, puis une nouvelle demande est possible", async () => {
    const updater = new FakeUpdater();
    updater.installError = new Error("boum");
    const { run } = setup({ updater });
    expect((await run()).at(-1)).toEqual({ state: "failed" });
    updater.installError = undefined;
    expect((await run()).at(-1)).toEqual({ state: "installing", version: "1.2.3" });
  });

  it("une seule mise à jour à la fois : la seconde demande reçoit l'état courant", async () => {
    const updater = new FakeUpdater();
    let release: () => void = () => {};
    updater.during = (onProgress) => {
      onProgress(30);
      return new Promise<void>((resolve) => (release = resolve));
    };
    const { update, run } = setup({ updater });
    const first = run();
    await Promise.resolve();
    const second: UpdateStatus[] = [];
    await update.execute(false, (status) => second.push(status));
    expect(second).toEqual([{ state: "downloading", percent: 30 }]);
    expect(updater.prepares).toBe(1);
    release();
    await first;
    expect(updater.installs).toBe(1);
  });

  it("après la fin d'une mise à jour, une demande repart de zéro", async () => {
    const updater = new FakeUpdater();
    updater.outcome = { kind: "up_to_date" };
    const { run } = setup({ updater });
    await run();
    await run();
    expect(updater.prepares).toBe(2);
  });

  it("après installing, l'état reste terminal : toute nouvelle demande reçoit installing, sans rien relancer", async () => {
    const updater = new FakeUpdater();
    const { update, run } = setup({ updater });
    expect((await run()).at(-1)).toEqual({ state: "installing", version: "1.2.3" });
    const again: UpdateStatus[] = [];
    await update.execute(true, (status) => again.push(status));
    expect(again).toEqual([{ state: "installing", version: "1.2.3" }]);
    expect(updater.prepares).toBe(1);
    expect(updater.installs).toBe(1);
  });
});
