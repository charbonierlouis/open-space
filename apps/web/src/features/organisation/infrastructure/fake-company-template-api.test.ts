import { describe, expect, it } from "vitest";
import { FakeCompanyTemplateApi } from "./fake-company-template-api";

describe("FakeCompanyTemplateApi", () => {
  it("liste ses modèles et retient les applications", async () => {
    const api = new FakeCompanyTemplateApi([
      { id: "t", name: "T", description: "d", icon: "x", offices: [] },
    ]);
    expect(await api.list()).toMatchObject({ ok: true, value: [{ id: "t" }] });
    expect(await api.apply("t", { a: "p" })).toEqual({
      ok: true,
      value: { offices: 0, agents: 0 },
    });
    expect(api.applied).toEqual([{ templateId: "t", projects: { a: "p" } }]);
  });

  it("peut échouer à la demande", async () => {
    const api = new FakeCompanyTemplateApi([], { kind: "unavailable" });
    expect(await api.list()).toEqual({ ok: false, error: { kind: "unavailable" } });
    expect(await api.apply("t", {})).toEqual({ ok: false, error: { kind: "unavailable" } });
  });
});
