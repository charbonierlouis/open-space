import { describe, expect, it } from "vitest";
import { MIN_BRIDGE_VERSION } from "../domain/bridge-version-policy";
import { effectiveMinBridgeVersionFromEnv } from "./min-bridge-version";

describe("effectiveMinBridgeVersionFromEnv", () => {
  it("sans variable : le minimum du code", () => {
    expect(effectiveMinBridgeVersionFromEnv(undefined)).toBe(MIN_BRIDGE_VERSION);
    expect(effectiveMinBridgeVersionFromEnv("")).toBe(MIN_BRIDGE_VERSION);
  });

  it("la variable relève le minimum", () => {
    expect(effectiveMinBridgeVersionFromEnv("3.1.4")).toBe("3.1.4");
  });

  it("une variable illisible est ignorée", () => {
    expect(effectiveMinBridgeVersionFromEnv("latest")).toBe(MIN_BRIDGE_VERSION);
  });
});
