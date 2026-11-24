import { describe, expect, it } from "vitest";
import { BrowserScheduler } from "./browser-scheduler";
import { MathRandom } from "./math-random";
import { SystemClock } from "./system-clock";

describe("SystemClock", () => {
  it("renvoie l'heure courante en millisecondes", () => {
    const before = Date.now();
    const now = new SystemClock().now();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});

describe("MathRandom", () => {
  it("renvoie un nombre dans [0, 1[", () => {
    const value = new MathRandom().next();
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(1);
  });
});

describe("BrowserScheduler", () => {
  it("exécute la tâche après le délai", async () => {
    const ran = new Promise<void>((resolve) => new BrowserScheduler().schedule(5, resolve));
    await expect(ran).resolves.toBeUndefined();
  });

  it("n'exécute pas une tâche annulée", async () => {
    const scheduler = new BrowserScheduler();
    let ran = false;
    const cancel = scheduler.schedule(5, () => {
      ran = true;
    });
    cancel();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(ran).toBe(false);
  });
});
