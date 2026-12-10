import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HTML_FRAME_CSP } from "./deliverable-html-frame";

/**
 * Le bridge n'importe rien du web : son essai Chromium (#153) recopie `HTML_FRAME_CSP`. Ce test
 * empêche les deux copies de diverger : la CSP du bridge doit être identique, directive par directive.
 */
const COPY = fileURLToPath(
  new URL(
    "../../../../../bridge/src/infrastructure/esbuild/esbuild-component-compiler.chromium.integration.test.ts",
    import.meta.url,
  ),
);

describe("copie de HTML_FRAME_CSP dans l'essai Chromium du bridge", () => {
  it("est identique à la CSP du cadre isolé", () => {
    const source = readFileSync(COPY, "utf8");
    const block = /const HTML_FRAME_CSP = \[([\s\S]*?)\]\.join\("; "\)/.exec(source)?.[1];
    expect(block).toBeDefined();
    const directives = [...(block ?? "").matchAll(/"([^"]+)"/g)].map((match) => match[1]);
    expect(directives.join("; ")).toBe(HTML_FRAME_CSP);
  });
});
