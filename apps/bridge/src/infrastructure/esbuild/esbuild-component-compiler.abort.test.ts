import type * as Esbuild from "esbuild";
import type { BuildContext } from "esbuild";
import { describe, expect, it, vi } from "vitest";
import { EsbuildComponentCompiler } from "./esbuild-component-compiler";

// Annulation pendant `context()` d'esbuild : l'écouteur d'annulation n'était posé qu'après, donc un
// signal déjà annulé n'était plus vu et la compilation se poursuivait pour rien.
const rebuilds = vi.hoisted(() => ({ calls: 0, controller: null as AbortController | null }));

vi.mock("esbuild", async (importOriginal) => {
  const real = await importOriginal<typeof Esbuild>();
  return {
    ...real,
    context: async (...args: Parameters<typeof real.context>): Promise<BuildContext> => {
      rebuilds.controller?.abort();
      const ctx = await real.context(...args);
      const rebuild = ctx.rebuild.bind(ctx);
      ctx.rebuild = (() => {
        rebuilds.calls += 1;
        return rebuild();
      }) as BuildContext["rebuild"];
      return ctx;
    },
  };
});

describe("EsbuildComponentCompiler — annulation pendant context()", () => {
  it("rejette sans lancer la construction", async () => {
    const controller = new AbortController();
    rebuilds.controller = controller;
    rebuilds.calls = 0;
    await expect(
      new EsbuildComponentCompiler().compile({
        source: "export default () => null;",
        language: "tsx",
        signal: controller.signal,
      }),
    ).rejects.toThrow();
    expect(rebuilds.calls).toBe(0);
  }, 30_000);
});

describe("EsbuildComponentCompiler — délai armé avant Tailwind", () => {
  it("un délai trop court est vu même si Tailwind seul le dépasse", async () => {
    rebuilds.controller = null;
    const source = Array.from({ length: 50_000 }, (_, i) => `w-${i} `).join("");
    const started = performance.now();
    const result = await new EsbuildComponentCompiler({ timeoutMs: 1 }).compile({
      source: `export default () => null;\n// ${source}`,
      language: "tsx",
      signal: new AbortController().signal,
    });
    expect(result).toEqual({
      ok: false,
      reason: "compile_error",
      message: "délai de compilation dépassé",
    });
    expect(performance.now() - started).toBeLessThan(3_000);
  }, 30_000);
});
