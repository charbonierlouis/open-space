import { describe, expect, it } from "vitest";
import { readRunningDeploymentId } from "./dom-running-version";

describe("readRunningDeploymentId", () => {
  it("lit data-dpl-id de l'élément racine", () => {
    expect(readRunningDeploymentId({ dataset: { dplId: "dpl_1" } })).toBe("dpl_1");
  });

  it("sans attribut : null", () => {
    expect(readRunningDeploymentId({ dataset: {} })).toBeNull();
    expect(readRunningDeploymentId(null)).toBeNull();
  });
});
