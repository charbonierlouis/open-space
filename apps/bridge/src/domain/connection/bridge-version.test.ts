import { describe, expect, it } from "vitest";
import { parseBridgeVersion } from "./bridge-version";

describe("parseBridgeVersion : semver strict X.Y.Z", () => {
  it("accepte une version X.Y.Z", () => {
    expect(parseBridgeVersion("0.0.0")).toBe("0.0.0");
    expect(parseBridgeVersion("1.20.300")).toBe("1.20.300");
  });

  it.each([
    "",
    "1",
    "1.2",
    "1.2.3.4",
    "v1.2.3",
    "1.2.3-beta",
    "1.2.3+build",
    "01.2.3",
    " 1.2.3",
    "a.b.c",
  ])("refuse %j", (raw) => {
    expect(() => parseBridgeVersion(raw)).toThrow(/version/i);
  });

  it("refuse ce qui n'est pas une chaîne", () => {
    expect(() => parseBridgeVersion(undefined)).toThrow(/version/i);
    expect(() => parseBridgeVersion(1)).toThrow(/version/i);
  });
});
