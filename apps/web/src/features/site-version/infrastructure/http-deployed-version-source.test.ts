import { describe, expect, it } from "vitest";
import { HttpDeployedVersionSource } from "./http-deployed-version-source";

const json = (body: unknown, ok = true) => ({ ok, json: async () => body }) as unknown as Response;

describe("HttpDeployedVersionSource", () => {
  it("lit l'identifiant sans passer par le cache", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const source = new HttpDeployedVersionSource(async (url, init) => {
      calls.push({ url: String(url), init });
      return json({ deploymentId: "dpl_2" });
    });
    expect(await source.fetch()).toBe("dpl_2");
    expect(calls).toEqual([{ url: "/api/version", init: { cache: "no-store" } }]);
  });

  it.each([
    ["réponse en erreur", json({}, false)],
    ["corps inattendu", json({ autre: 1 })],
    ["identifiant vide", json({ deploymentId: "" })],
    ["identifiant nul", json({ deploymentId: null })],
  ])("%s : null", async (_n, response) => {
    expect(await new HttpDeployedVersionSource(async () => response).fetch()).toBeNull();
  });
});
