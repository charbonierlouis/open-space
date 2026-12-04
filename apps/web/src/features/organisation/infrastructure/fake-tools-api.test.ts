import { describe, expect, it } from "vitest";
import { toolFixture } from "../../../testing/organisation-fixtures";
import { FakeToolsApi } from "./fake-tools-api";

describe("FakeToolsApi", () => {
  it("ajoute, liste et retire des outils, avec les règles du domaine", async () => {
    const api = new FakeToolsApi();
    const added = await api.add({ kind: "browser", name: "Navigateur" });
    expect(added).toEqual({
      ok: true,
      value: { id: "browser", kind: "browser", name: "Navigateur" },
    });
    expect(await api.list()).toEqual({
      ok: true,
      value: [{ id: "browser", kind: "browser", name: "Navigateur" }],
    });
    expect(await api.add({ kind: "browser", name: "Navigateur" })).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "tool_exists" },
    });
    expect(await api.remove("browser")).toEqual({ ok: true, value: undefined });
    expect(await api.list()).toEqual({ ok: true, value: [] });
  });

  it("refuse un secret dans l'adresse, en gardant le champ", async () => {
    const api = new FakeToolsApi();
    const result = await api.add({
      kind: "connector",
      name: "Docs",
      transport: "http",
      url: "https://docs.example.com/mcp?token=abc",
    });
    expect(result).toMatchObject({ ok: false, error: { kind: "rejected", field: "url" } });
  });

  it("retient les accès posés sur les bureaux et les agents", async () => {
    const api = new FakeToolsApi([toolFixture()]);
    await api.setOfficeAccess("o", { mode: "explicit", toolIds: ["docs"] });
    await api.setAgentAccess("a", { mode: "inherit" });
    expect(api.officeAccess).toEqual({ o: { mode: "explicit", toolIds: ["docs"] } });
    expect(api.agentAccess).toEqual({ a: { mode: "inherit" } });
  });

  it("peut échouer à la demande", async () => {
    const api = new FakeToolsApi([], { kind: "unavailable" });
    expect(await api.list()).toEqual({ ok: false, error: { kind: "unavailable" } });
    expect(await api.setAgentAccess("a", { mode: "inherit" })).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});
