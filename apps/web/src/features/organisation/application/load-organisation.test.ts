import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { LoadOrganisation } from "./load-organisation";

describe("LoadOrganisation", () => {
  it("charge les bureaux et range les agents par bureau", async () => {
    const api = new FakeOrganisationApi({
      offices: [officeFixture({ id: "a" }), officeFixture({ id: "b" })],
      agents: [
        agentFixture({ id: "1", officeId: "a" }),
        agentFixture({ id: "2", officeId: "b" }),
        agentFixture({ id: "3", officeId: null }),
      ],
    });
    const result = await new LoadOrganisation(api).execute();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.offices.map((office) => office.id)).toEqual(["a", "b"]);
    expect(result.value.agentsByOffice["a"]?.map((agent) => agent.id)).toEqual(["1"]);
    expect(result.value.agentsByOffice["b"]?.map((agent) => agent.id)).toEqual(["2"]);
  });

  it("réussit sans bureau", async () => {
    const result = await new LoadOrganisation(new FakeOrganisationApi()).execute();
    expect(result).toEqual({
      ok: true,
      value: {
        offices: [],
        agentsByOffice: {},
        tasks: { status: "ready", tasks: [], truncated: false },
        breakRoom: null,
        groups: { status: "ready", groups: [] },
      },
    });
  });

  it("signale « indisponible » si l'API l'est", async () => {
    const api = new FakeOrganisationApi({ offices: [officeFixture()] });
    api.readFailure = { kind: "unavailable" };
    expect(await new LoadOrganisation(api).execute()).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });

  it("charge aussi les tâches, sans leur tentative (détail de la répartition)", async () => {
    const api = new FakeOrganisationApi({
      offices: [officeFixture({ id: "a" })],
      tasks: [taskFixture({ id: "t1", officeId: "a", status: "backlog", agentId: null })],
    });
    const result = await new LoadOrganisation(api).execute();
    const tasks =
      result.ok && result.value.tasks.status === "ready" ? result.value.tasks.tasks : [];
    expect(tasks.map((task) => task.id)).toEqual(["t1"]);
    expect("attempt" in tasks[0]!).toBe(false);
  });

  it("une panne des seules tâches ne rend pas l'Organisation indisponible : bureaux et agents restent", async () => {
    const api = new FakeOrganisationApi({
      offices: [officeFixture({ id: "a" })],
      agents: [agentFixture({ id: "1", officeId: "a" })],
    });
    api.taskFailure = { kind: "unavailable" };
    const result = await new LoadOrganisation(api).execute();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.offices.map((office) => office.id)).toEqual(["a"]);
    expect(result.value.agentsByOffice["a"]?.map((agent) => agent.id)).toEqual(["1"]);
    expect(result.value.tasks).toEqual({ status: "unavailable" });
  });

  it("une liste de tâches tronquée est chargée et signalée", async () => {
    const api = new FakeOrganisationApi({
      offices: [officeFixture({ id: "a" })],
      tasks: [taskFixture({ id: "t1", officeId: "a" })],
    });
    api.tasksTruncated = true;
    const result = await new LoadOrganisation(api).execute();
    expect(result.ok && result.value.tasks).toMatchObject({ status: "ready", truncated: true });
  });

  it("signale « indisponible » si les bureaux ou les agents sont illisibles", async () => {
    const api = new FakeOrganisationApi({ offices: [officeFixture()] });
    api.readFailure = { kind: "unavailable" };
    expect(await new LoadOrganisation(api).execute()).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});
