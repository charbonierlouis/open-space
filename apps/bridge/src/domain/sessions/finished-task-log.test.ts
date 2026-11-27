import { describe, expect, it } from "vitest";
import { FakeClock } from "../../testing/fake-clock";
import type { TaskCompleted, TaskFailed } from "./events";
import { FinishedTaskLog } from "./finished-task-log";

const usage = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0,
  durationMs: 1,
  numTurns: 1,
};

const completed = (n: number): TaskCompleted => ({
  kind: "TaskCompleted",
  taskId: `t${n}`,
  agentId: "a1",
  attemptId: `at${n}`,
  result: `r${n}`,
  usage,
});

const failed = (n: number): TaskFailed => ({
  kind: "TaskFailed",
  taskId: `t${n}`,
  agentId: "a1",
  attemptId: `at${n}`,
  reason: "interrupted",
  message: "m",
});

const RETENTION = 60_000;

function setup(maxEntries = 20) {
  const clock = new FakeClock(1_000);
  const log = new FinishedTaskLog({ now: () => clock.now(), maxEntries, retentionMs: RETENTION });
  return { clock, log };
}

describe("FinishedTaskLog", () => {
  it("est vide au départ", () => {
    expect(setup().log.entries()).toEqual([]);
  });

  it("conserve les fins (réussies et en échec) avec leur attemptId, de la plus ancienne à la plus récente", () => {
    const { log } = setup();
    log.record(completed(1));
    log.record(failed(2));
    log.record(completed(3));
    expect(log.entries()).toEqual([completed(1), failed(2), completed(3)]);
    expect(log.entries().map((e) => e.attemptId)).toEqual(["at1", "at2", "at3"]);
  });

  it("borne le journal : 21 fins donnent les 20 plus récentes", () => {
    const { log } = setup(20);
    for (let n = 1; n <= 21; n++) log.record(completed(n));
    const entries = log.entries();
    expect(entries).toHaveLength(20);
    expect(entries[0]).toEqual(completed(2));
    expect(entries[19]).toEqual(completed(21));
  });

  it("purge les entrées expirées (horloge simulée), garde les autres", () => {
    const { clock, log } = setup();
    log.record(completed(1));
    clock.advance(RETENTION / 2);
    log.record(completed(2));
    clock.advance(RETENTION / 2 + 1);
    // t1 a (RETENTION + 1) ms, t2 a (RETENTION / 2 + 1) ms.
    expect(log.entries()).toEqual([completed(2)]);
    clock.advance(RETENTION);
    expect(log.entries()).toEqual([]);
  });

  it("garde une fin d'exactement la durée de rétention, la purge au-delà", () => {
    const { clock, log } = setup();
    log.record(completed(1));
    clock.advance(RETENTION);
    expect(log.entries()).toEqual([completed(1)]);
    clock.advance(1);
    expect(log.entries()).toEqual([]);
  });

  it("purge aussi à l'enregistrement : une entrée expirée ne compte plus dans la borne", () => {
    const { clock, log } = setup(2);
    log.record(completed(1));
    clock.advance(RETENTION + 1);
    log.record(completed(2));
    log.record(completed(3));
    expect(log.entries()).toEqual([completed(2), completed(3)]);
  });

  it("renvoie une copie : modifier le résultat ne modifie pas le journal", () => {
    const { log } = setup();
    log.record(completed(1));
    log.entries().pop();
    expect(log.entries()).toHaveLength(1);
  });
});
