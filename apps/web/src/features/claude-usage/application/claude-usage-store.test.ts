import { beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../../testing/fake-clock";
import type { UsageState, WindowUsage } from "../domain/claude-usage";
import { ClaudeUsageStore } from "./claude-usage-store";
import type { UsageLink, UsageNotice } from "./ports";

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
});
