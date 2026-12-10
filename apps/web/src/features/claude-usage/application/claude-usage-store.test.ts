import { beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../../testing/fake-clock";
import type { UsageState, WindowUsage } from "../domain/claude-usage";
import type { Dismissals } from "../domain/usage-alert";
import { UNKNOWN_RESET_RETRY_MS } from "../domain/usage-pause";
import { ClaudeUsageStore } from "./claude-usage-store";
import type { DismissalStore, UsageLink, UsageNotice } from "./ports";

class FakeUsageLink implements UsageLink {
  private readonly listeners = new Set<(n: UsageNotice) => void>();
  subscribe(listener: (n: UsageNotice) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  emit(notice: UsageNotice): void {
    for (const l of [...this.listeners]) l(notice);
  }
  get count(): number {
    return this.listeners.size;
  }
}

const win = (over: Partial<WindowUsage> = {}): WindowUsage => ({
  percent: 85,
  resetsAt: 100_000,
  level: "near_limit",
  ...over,
});
const usage = (session: WindowUsage | null): UsageState => ({
  kind: "available",
  observedAt: 1_000,
  session,
  week: null,
});

describe("ClaudeUsageStore", () => {
  let link: FakeUsageLink;
  let clock: FakeClock;
  let store: ClaudeUsageStore;
  let stop: () => void;
  let notified: number;

  beforeEach(() => {
    link = new FakeUsageLink();
    clock = new FakeClock(2_000);
    store = new ClaudeUsageStore(link, clock);
    notified = 0;
    store.subscribe(() => (notified += 1));
    stop = store.start();
  });

  it("démarre sans observation : unknown, pas d'alerte, pas de pause", () => {
    expect(store.getState()).toMatchObject({
      usage: { kind: "unknown" },
      alert: null,
      pause: null,
    });
  });

  it("publie l'utilisation reçue et l'alerte à 80 %", () => {
    link.emit({ type: "usage", usage: usage(win()) });
    const state = store.getState();
    expect(state.usage).toMatchObject({ kind: "available" });
    expect(state.alert?.windows[0]).toMatchObject({ kind: "session", percent: 85 });
    expect(notified).toBe(1);
  });

  it("« Compris » masque l'alerte, qui ne revient pas pour le même niveau", () => {
    link.emit({ type: "usage", usage: usage(win()) });
    store.acknowledgeAlert();
    expect(store.getState().alert).toBeNull();
    link.emit({ type: "usage", usage: usage(win({ percent: 90 })) });
    expect(store.getState().alert).toBeNull();
  });

  it("l'alerte revient après la remise à zéro puis une nouvelle montée", () => {
    link.emit({ type: "usage", usage: usage(win()) });
    store.acknowledgeAlert();
    link.emit({ type: "usage", usage: usage(win({ percent: 3, level: "normal" })) });
    link.emit({ type: "usage", usage: usage(win({ resetsAt: 900_000 })) });
    expect(store.getState().alert).not.toBeNull();
  });

  it("la limite atteinte met en pause, jusqu'à la remise à zéro", () => {
    link.emit({
      type: "usage",
      usage: usage(win({ percent: 100, level: "limit_reached", resetsAt: 50_000 })),
    });
    expect(store.getState().pause).toEqual({ window: "session", resumesAt: 50_000 });
    expect(store.isPaused()).toBe(true);
    clock.advance(48_000);
    expect(store.isPaused()).toBe(false);
  });

  it("refresh() relit l'horloge : la pause se lève sans nouvel événement", () => {
    link.emit({
      type: "usage",
      usage: usage(win({ percent: 100, level: "limit_reached", resetsAt: 50_000 })),
    });
    clock.advance(60_000);
    store.refresh();
    expect(store.getState().pause).toBeNull();
    expect(store.getState().usage).toMatchObject({ session: { percent: 0, level: "normal" } });
  });

  it("l'ordinateur délié : retour à unknown, plus de pause", () => {
    link.emit({
      type: "usage",
      usage: usage(win({ percent: 100, level: "limit_reached", resetsAt: 50_000 })),
    });
    link.emit({ type: "unlinked" });
    expect(store.getState()).toMatchObject({ usage: { kind: "unknown" }, pause: null });
    expect(store.isPaused()).toBe(false);
  });

  it("getState renvoie la même référence tant que rien ne change", () => {
    const first = store.getState();
    expect(store.getState()).toBe(first);
    link.emit({ type: "usage", usage: { kind: "unknown" } });
    expect(store.getState()).toBe(first);
  });

  it("l'arrêt désabonne", () => {
    stop();
    expect(link.count).toBe(0);
  });

  it("nextChangeAt : prochaine échéance locale (remise à zéro) pour relire à temps", () => {
    link.emit({ type: "usage", usage: usage(win({ resetsAt: 70_000 })) });
    expect(store.getState().nextChangeAt).toBe(70_000);
    link.emit({ type: "usage", usage: { kind: "unavailable" } });
    expect(store.getState().nextChangeAt).toBeNull();
  });
  it("limite atteinte sans remise à zéro connue : prochaine échéance = observation + délai de nouvel essai (#15)", () => {
    link.emit({
      type: "usage",
      usage: usage(win({ percent: 100, level: "limit_reached", resetsAt: null })),
    });
    expect(store.getState().nextChangeAt).toBe(1_000 + UNKNOWN_RESET_RETRY_MS);
  });

  describe("coupure par la limite sans remise à zéro future connue (boucle de relance)", () => {
    it("une coupure réarme la pause : maintenant + délai de nouvel essai", () => {
      link.emit({ type: "limit_hit" });
      expect(store.getState().pause).toEqual({
        window: "session",
        resumesAt: 2_000 + UNKNOWN_RESET_RETRY_MS,
      });
      expect(store.isPaused()).toBe(true);
    });

    it("pause → reprise → nouvelle coupure : de nouveau en pause, une seule relance par période", () => {
      link.emit({ type: "limit_hit" });
      clock.advance(UNKNOWN_RESET_RETRY_MS);
      store.refresh();
      expect(store.isPaused()).toBe(false);
      expect(store.getState().pause).toBeNull();
      link.emit({ type: "limit_hit" });
      expect(store.isPaused()).toBe(true);
      expect(store.getState().pause?.resumesAt).toBe(2_000 + 2 * UNKNOWN_RESET_RETRY_MS);
      // Une deuxième coupure pendant la période ne repousse pas la reprise.
      clock.advance(10_000);
      link.emit({ type: "limit_hit" });
      expect(store.getState().pause?.resumesAt).toBe(2_000 + 2 * UNKNOWN_RESET_RETRY_MS);
    });

    it("une remise à zéro future connue prime : la coupure ne la rallonge ni ne la raccourcit", () => {
      link.emit({
        type: "usage",
        usage: usage(win({ percent: 100, level: "limit_reached", resetsAt: 900_000 })),
      });
      link.emit({ type: "limit_hit" });
      expect(store.getState().pause?.resumesAt).toBe(900_000);
    });

    it("une nouvelle observation remplace le réarmement local", () => {
      link.emit({ type: "limit_hit" });
      link.emit({ type: "usage", usage: usage(win({ percent: 10, level: "normal" })) });
      expect(store.isPaused()).toBe(false);
    });
  });
});

class MemoryDismissals implements DismissalStore {
  saved: Dismissals[] = [];
  constructor(public current: Dismissals = {}) {}
  load(): Dismissals {
    return this.current;
  }
  save(dismissals: Dismissals): void {
    this.current = dismissals;
    this.saved.push(dismissals);
  }
}

describe("ClaudeUsageStore : « Compris » mémorisé (#15)", () => {
  const setup = (memory: MemoryDismissals) => {
    const link = new FakeUsageLink();
    const store = new ClaudeUsageStore(link, new FakeClock(2_000), memory);
    store.start();
    return { link, store };
  };

  it("« Compris » est enregistré, par fenêtre et remise à zéro", () => {
    const memory = new MemoryDismissals();
    const { link, store } = setup(memory);
    link.emit({ type: "usage", usage: usage(win()) });
    store.acknowledgeAlert();
    expect(memory.current).toEqual({ session: { level: "near_limit", resetsAt: 100_000 } });
  });

  it("après un rechargement, l'alerte acquittée ne revient pas", () => {
    const memory = new MemoryDismissals({ session: { level: "near_limit", resetsAt: 100_000 } });
    const { link, store } = setup(memory);
    link.emit({ type: "usage", usage: usage(win()) });
    expect(store.getState().alert).toBeNull();
  });

  it("l'acquittement survit à la perte du lien et à l'absence de mesure", () => {
    const memory = new MemoryDismissals({ session: { level: "near_limit", resetsAt: 100_000 } });
    const { link, store } = setup(memory);
    link.emit({ type: "unlinked" });
    link.emit({ type: "usage", usage: { kind: "unknown" } });
    expect(memory.current).toEqual({ session: { level: "near_limit", resetsAt: 100_000 } });
    link.emit({ type: "usage", usage: usage(win()) });
    expect(store.getState().alert).toBeNull();
  });

  it("une remise à zéro efface l'acquittement enregistré", () => {
    const memory = new MemoryDismissals({ session: { level: "near_limit", resetsAt: 100_000 } });
    const { link } = setup(memory);
    link.emit({ type: "usage", usage: usage(win({ percent: 3, level: "normal" })) });
    expect(memory.current).toEqual({});
  });
});
