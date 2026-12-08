import { describe, expect, it } from "vitest";
import { ElectronAppUpdater, type AutoUpdaterLike } from "./electron-app-updater";

type CheckResult = Awaited<ReturnType<AutoUpdaterLike["checkForUpdates"]>>;

class FakeAutoUpdater implements AutoUpdaterLike {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  checks = 0;
  downloads = 0;
  quits: Array<[boolean, boolean]> = [];
  check: CheckResult | Error = { isUpdateAvailable: true, updateInfo: { version: "2.0.0" } };
  download: Error | null = null;
  progress: number[] = [];
  private readonly listeners = new Set<(info: { percent: number }) => void>();
  get listenerCount(): number {
    return this.listeners.size;
  }
  async checkForUpdates(): Promise<CheckResult> {
    this.checks += 1;
    if (this.check instanceof Error) throw this.check;
    return this.check;
  }
  async downloadUpdate(): Promise<unknown> {
    this.downloads += 1;
    for (const percent of this.progress) for (const l of this.listeners) l({ percent });
    if (this.download) throw this.download;
    return [];
  }
  on(_event: "download-progress", listener: (info: { percent: number }) => void): unknown {
    this.listeners.add(listener);
    return this;
  }
  off(_event: "download-progress", listener: (info: { percent: number }) => void): unknown {
    this.listeners.delete(listener);
    return this;
  }
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void {
    this.quits.push([isSilent ?? false, isForceRunAfter ?? false]);
  }
}

function setup(over: { isPackaged?: boolean; beforeInstall?: () => void } = {}) {
  const auto = new FakeAutoUpdater();
  const updater = new ElectronAppUpdater({
    autoUpdater: auto,
    isPackaged: over.isPackaged ?? true,
    ...(over.beforeInstall ? { beforeQuitAndInstall: over.beforeInstall } : {}),
  });
  return { auto, updater };
}

describe("ElectronAppUpdater", () => {
  it("désactive le téléchargement et l'installation automatiques : le site décide", () => {
    const { auto } = setup();
    expect(auto.autoDownload).toBe(false);
    expect(auto.autoInstallOnAppQuit).toBe(false);
  });

  it("application non empaquetée (développement) : up_to_date, sans toucher au programme de mise à jour", async () => {
    const { auto, updater } = setup({ isPackaged: false });
    expect(await updater.prepare(() => {})).toEqual({ kind: "up_to_date" });
    expect(auto.checks).toBe(0);
  });

  it("aucun résultat (flux non configuré) ou aucune mise à jour : up_to_date", async () => {
    const { auto, updater } = setup();
    auto.check = null;
    expect(await updater.prepare(() => {})).toEqual({ kind: "up_to_date" });
    auto.check = { isUpdateAvailable: false, updateInfo: { version: "1.0.0" } };
    expect(await updater.prepare(() => {})).toEqual({ kind: "up_to_date" });
    expect(auto.downloads).toBe(0);
  });

  it("mise à jour disponible : téléchargement avec progression, puis ready avec la version", async () => {
    const { auto, updater } = setup();
    auto.progress = [5, 55.5, 100];
    const seen: number[] = [];
    expect(await updater.prepare((p) => seen.push(p))).toEqual({ kind: "ready", version: "2.0.0" });
    expect(seen).toEqual([5, 55.5, 100]);
    expect(auto.downloads).toBe(1);
    // L'écouteur de progression ne fuit pas d'une préparation à l'autre.
    expect(auto.listenerCount).toBe(0);
  });

  it("version annoncée qui n'est pas du semver X.Y.Z : failed, rien n'est téléchargé", async () => {
    const { auto, updater } = setup();
    auto.check = { isUpdateAvailable: true, updateInfo: { version: "2.0.0-beta.1" } };
    expect(await updater.prepare(() => {})).toEqual({ kind: "failed" });
    expect(auto.downloads).toBe(0);
  });

  it("échec de la recherche ou du téléchargement : failed, sans exception", async () => {
    const { auto, updater } = setup();
    auto.check = new Error("hors ligne");
    expect(await updater.prepare(() => {})).toEqual({ kind: "failed" });
    auto.check = { isUpdateAvailable: true, updateInfo: { version: "2.0.0" } };
    auto.download = new Error("disque plein");
    expect(await updater.prepare(() => {})).toEqual({ kind: "failed" });
    expect(auto.listenerCount).toBe(0);
  });

  it("quitAndInstall : prévient avant, installe puis relance l'application", () => {
    const calls: string[] = [];
    const { auto, updater } = setup({ beforeInstall: () => calls.push("before") });
    updater.quitAndInstall();
    expect(calls).toEqual(["before"]);
    expect(auto.quits).toEqual([[false, true]]);
  });
});
