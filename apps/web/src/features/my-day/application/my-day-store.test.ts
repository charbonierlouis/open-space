import { beforeEach, describe, expect, it } from "vitest";
import type { JournalRecord } from "../domain/day-summary";
import { MyDayStore } from "./my-day-store";
import type { ActivityHistory } from "./ports";

const at = (hour: number, minute = 0) => new Date(2026, 0, 5, hour, minute).getTime();
const NOW = at(16);

class FakeHistory implements ActivityHistory {
  records: JournalRecord[] | null = [];
  truncated = false;
  requestedSince: number[] = [];
  async since(from: number): Promise<{ records: JournalRecord[]; truncated: boolean } | null> {
    this.requestedSince.push(from);
    return this.records === null ? null : { records: this.records, truncated: this.truncated };
  }
}
const done = (hour: number, taskId: string): JournalRecord => ({
  at: at(hour),
  kind: "task.completed",
  taskId,
  agentId: "a1",
});

describe("MyDayStore", () => {
  let history: FakeHistory;
  let store: MyDayStore;
  let notified: number;

  beforeEach(() => {
    history = new FakeHistory();
    store = new MyDayStore(history);
    notified = 0;
    store.subscribe(() => (notified += 1));
  });

  it("commence en chargement, sans chiffres", () => {
    expect(store.getState()).toMatchObject({ status: "loading", summary: null, celebrations: 0 });
  });

  it("lit le journal depuis minuit d'hier et publie le résumé", async () => {
    history.records = [done(9, "t1"), done(10, "t2")];
    await store.refresh(NOW, []);
    expect(history.requestedSince).toEqual([new Date(2026, 0, 4).getTime()]);
    expect(store.getState()).toMatchObject({ status: "ready", summary: { finishedToday: 2 } });
    expect(notified).toBeGreaterThan(0);
  });

  it("une tâche de plus : un « +1 » (compteur de célébrations), jamais au premier chargement", async () => {
    history.records = [done(9, "t1")];
    await store.refresh(NOW, []);
    expect(store.getState().celebrations).toBe(0);
    history.records = [done(9, "t1"), done(15, "t2")];
    await store.refresh(NOW, []);
    expect(store.getState().celebrations).toBe(1);
    await store.refresh(NOW, []);
    expect(store.getState().celebrations).toBe(1);
  });

  it("journal illisible : indisponible, et les chiffres déjà connus sont gardés", async () => {
    history.records = [done(9, "t1")];
    await store.refresh(NOW, []);
    history.records = null;
    await store.refresh(NOW, []);
    expect(store.getState()).toMatchObject({
      status: "unavailable",
      summary: { finishedToday: 1 },
    });
  });

  it("sans chiffres connus, un journal illisible n'en invente pas", async () => {
    history.records = null;
    await store.refresh(NOW, []);
    expect(store.getState()).toMatchObject({ status: "unavailable", summary: null });
  });

  it("une demande reçue pendant une lecture provoque une seule relance", async () => {
    const first = store.refresh(NOW, []);
    const second = store.refresh(NOW, []);
    await Promise.all([first, second]);
    expect(history.requestedSince).toHaveLength(2);
  });
  it("journal tronqué : le résumé est marqué partiel, puis complet à la lecture suivante", async () => {
    history.records = [done(9, "t1")];
    history.truncated = true;
    await store.refresh(NOW, []);
    expect(store.getState().partial).toBe(true);
    history.truncated = false;
    await store.refresh(NOW, []);
    expect(store.getState().partial).toBe(false);
  });
});
