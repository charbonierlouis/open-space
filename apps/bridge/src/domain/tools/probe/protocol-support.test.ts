import { TOOL_PROBE_PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { supportsToolProbe } from "./protocol-support";

describe("supportsToolProbe", () => {
  it("à partir de TOOL_PROBE_PROTOCOL_VERSION seulement", () => {
    expect(supportsToolProbe(TOOL_PROBE_PROTOCOL_VERSION)).toBe(true);
    expect(supportsToolProbe(TOOL_PROBE_PROTOCOL_VERSION + 1)).toBe(true);
    expect(supportsToolProbe(TOOL_PROBE_PROTOCOL_VERSION - 1)).toBe(false);
    expect(supportsToolProbe(12)).toBe(false);
  });
});
