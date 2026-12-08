import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BRIDGE_VERSION } from "./bridge-version";

describe("BRIDGE_VERSION", () => {
  it("est la version du package du bridge, au format X.Y.Z", () => {
    const pkg = JSON.parse(
      readFileSync(new URL("../../../package.json", import.meta.url), "utf8"),
    ) as { version: string };
    expect(BRIDGE_VERSION).toBe(pkg.version);
    expect(BRIDGE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
