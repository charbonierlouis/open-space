import { describe, expect, it } from "vitest";
import { getSiteVersion } from "./version-handler";

describe("GET /api/version", () => {
  it("renvoie uniquement l'identifiant de déploiement, sans cache", async () => {
    const response = getSiteVersion({ deploymentId: () => "dpl_42" });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ deploymentId: "dpl_42" });
  });

  it("sans identifiant (développement) : null", async () => {
    const response = getSiteVersion({ deploymentId: () => null });
    expect(await response.json()).toEqual({ deploymentId: null });
  });
});
