import { describe, expect, it } from "vitest";
import type { AvailableModels } from "../domain/sessions/model-availability";
import { CheckModels, FAILURE_TTL_MS, SUCCESS_TTL_MS } from "./check-models";
import type { Clock } from "./ports/clock";
import type { Logger } from "./ports/logger";
import type { ModelCatalog, ModelRow } from "./ports/model-catalog";

class FakeClock implements Clock {
  time = 1_000;
  now() {
    return this.time;
  }
}

function setup(script: Array<ModelRow[] | Error | Promise<ModelRow[]>>) {
  const clock = new FakeClock();
  const errors: Array<[string, unknown]> = [];
  const logger: Logger = { info: () => {}, error: (m, c) => errors.push([m, c]) };
  let calls = 0;
  const catalog: ModelCatalog = {
    listModels: () => {
      const next = script[Math.min(calls, script.length - 1)]!;
      calls += 1;
      if (next instanceof Error) return Promise.reject(next);
      return Promise.resolve(next);
    },
  };
  return { clock, errors, calls: () => calls, check: new CheckModels(catalog, clock, logger) };
}

const rows = (...values: string[]): ModelRow[] => values.map((value) => ({ value }));
const KNOWN: AvailableModels = { status: "known", available: ["haiku", "sonnet"] };

describe("CheckModels", () => {
  it("traduit les lignes du catalogue en alias accessibles", async () => {
    const { check } = setup([rows("sonnet", "haiku")]);
    expect(await check.execute()).toEqual(KNOWN);
  });

  it("succès mémorisé 1 h : pas de seconde interrogation", async () => {
    const { check, clock, calls } = setup([rows("sonnet", "haiku")]);
    await check.execute();
    clock.time += SUCCESS_TTL_MS - 1;
    expect(await check.execute()).toEqual(KNOWN);
    expect(calls()).toBe(1);
    clock.time += 1;
    await check.execute();
    expect(calls()).toBe(2);
  });

  it("échec : unknown, mémorisé 1 min seulement, journalisé sans détail", async () => {
    const { check, clock, calls, errors } = setup([new Error("jeton sk-secret"), rows("opus")]);
    expect(await check.execute()).toEqual({ status: "unknown" });
    expect(errors).toHaveLength(1);
    expect(errors[0]![0]).not.toContain("sk-secret");
    clock.time += FAILURE_TTL_MS - 1;
    expect(await check.execute()).toEqual({ status: "unknown" });
    expect(calls()).toBe(1);
    clock.time += 1;
    expect(await check.execute()).toEqual({ status: "known", available: ["opus"] });
    expect(calls()).toBe(2);
  });

  it("liste sans alias : unknown (traité comme un échec court)", async () => {
    const { check, clock, calls } = setup([rows("default"), rows("sonnet")]);
    expect(await check.execute()).toEqual({ status: "unknown" });
    clock.time += FAILURE_TTL_MS;
    expect((await check.execute()).status).toBe("known");
    expect(calls()).toBe(2);
  });

  it("demandes simultanées : une seule interrogation partagée", async () => {
    let release!: (value: ModelRow[]) => void;
    const pending = new Promise<ModelRow[]>((resolve) => (release = resolve));
    const { check, calls } = setup([pending]);
    const all = Promise.all([check.execute(), check.execute(), check.execute()]);
    release(rows("haiku", "sonnet"));
    expect(await all).toEqual([KNOWN, KNOWN, KNOWN]);
    expect(calls()).toBe(1);
  });

  it("une erreur synchrone du port donne aussi unknown", async () => {
    const clock = new FakeClock();
    const check = new CheckModels(
      {
        listModels: () => {
          throw new Error("boum");
        },
      },
      clock,
      { info: () => {}, error: () => {} },
    );
    expect(await check.execute()).toEqual({ status: "unknown" });
  });
});
