import { describe, expect, it } from "vitest";
import { WorkflowsChanged } from "./workflows-changed";

describe("WorkflowsChanged : signal « la liste des workflows a changé » (#213)", () => {
  it("prévient chaque abonné à chaque notification", () => {
    const signal = new WorkflowsChanged();
    let a = 0;
    let b = 0;
    signal.subscribe(() => (a += 1));
    signal.subscribe(() => (b += 1));
    signal.notify();
    signal.notify();
    expect([a, b]).toEqual([2, 2]);
  });
  it("un abonné désabonné n'est plus prévenu", () => {
    const signal = new WorkflowsChanged();
    let calls = 0;
    const stop = signal.subscribe(() => (calls += 1));
    stop();
    signal.notify();
    expect(calls).toBe(0);
  });
  it("notifier sans abonné ne fait rien", () => {
    expect(() => new WorkflowsChanged().notify()).not.toThrow();
  });
});
