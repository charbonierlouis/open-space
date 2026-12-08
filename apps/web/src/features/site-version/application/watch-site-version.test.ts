import { describe, expect, it } from "vitest";
import {
  SITE_VERSION_POLL_MS,
  WatchSiteVersion,
  type DeployedVersionSource,
  type RunningVersion,
  type VersionClock,
  type VisibilitySignal,
} from "./watch-site-version";

class FakeSource implements DeployedVersionSource {
  value: string | null = "dpl_1";
  fails = false;
  calls = 0;
  async fetch(): Promise<string | null> {
    this.calls++;
    if (this.fails) throw new Error("réseau");
    return this.value;
  }
}

class FakeClock implements VersionClock {
  tasks = new Map<number, { every: number; task: () => void }>();
  private next = 0;
  every(ms: number, task: () => void): () => void {
    const id = this.next++;
    this.tasks.set(id, { every: ms, task });
    return () => this.tasks.delete(id);
  }
  tick(): void {
    for (const { task } of [...this.tasks.values()]) task();
  }
}

class FakeVisibility implements VisibilitySignal {
  private listeners = new Set<() => void>();
  onVisible(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  show(): void {
    for (const l of [...this.listeners]) l();
  }
  get count(): number {
    return this.listeners.size;
  }
}

/** Laisse les promesses en attente se résoudre (le fake ne programme aucun minuteur). */
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function setup(running: string | null = "dpl_1") {
  const source = new FakeSource();
  const clock = new FakeClock();
  const visibility = new FakeVisibility();
  const runningVersion: RunningVersion = { current: () => running };
  const seen: boolean[] = [];
  const watch = new WatchSiteVersion(source, runningVersion, clock, visibility);
  const stop = watch.start((outdated) => seen.push(outdated));
  return { source, clock, visibility, seen, stop };
}

describe("WatchSiteVersion", () => {
  it("interroge toutes les 10 minutes", async () => {
    const { clock, source } = setup();
    expect(SITE_VERSION_POLL_MS).toBe(10 * 60_000);
    expect([...clock.tasks.values()].map((t) => t.every)).toEqual([SITE_VERSION_POLL_MS]);
    clock.tick();
    await flush();
    expect(source.calls).toBe(1);
  });

  it("ne vérifie pas au chargement de la page", () => {
    expect(setup().source.calls).toBe(0);
  });

  it("vérifie au retour sur l'onglet", async () => {
    const { visibility, source } = setup();
    visibility.show();
    await flush();
    expect(source.calls).toBe(1);
  });

  it("signale une nouvelle version déployée", async () => {
    const { visibility, source, seen } = setup();
    source.value = "dpl_2";
    visibility.show();
    await flush();
    expect(seen).toEqual([true]);
  });

  it("même version : rien n'est signalé", async () => {
    const { visibility, seen } = setup();
    visibility.show();
    await flush();
    expect(seen).toEqual([]);
  });

  it("une fois en retard, cesse d'interroger", async () => {
    const { visibility, source, clock } = setup();
    source.value = "dpl_2";
    visibility.show();
    await flush();
    expect(clock.tasks.size).toBe(0);
    expect(visibility.count).toBe(0);
  });

  it("sans identifiant de la page (développement) : n'interroge jamais, aucun bandeau", async () => {
    const { visibility, source, clock, seen } = setup(null);
    expect(clock.tasks.size).toBe(0);
    expect(visibility.count).toBe(0);
    visibility.show();
    await flush();
    expect(source.calls).toBe(0);
    expect(seen).toEqual([]);
  });

  it("un échec réseau est silencieux et la surveillance continue", async () => {
    const { visibility, source, seen, clock } = setup();
    source.fails = true;
    visibility.show();
    await flush();
    expect(seen).toEqual([]);
    expect(clock.tasks.size).toBe(1);
  });

  it("l'arrêt retire les deux déclencheurs", () => {
    const { stop, clock, visibility } = setup();
    stop();
    expect(clock.tasks.size).toBe(0);
    expect(visibility.count).toBe(0);
  });

  it("une réponse qui arrive après l'arrêt est ignorée", async () => {
    const { stop, visibility, source, seen } = setup();
    source.value = "dpl_2";
    visibility.show();
    stop();
    await flush();
    expect(seen).toEqual([]);
  });
});
