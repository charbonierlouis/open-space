import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { ListCeoTeam } from "./list-ceo-team";

describe("ListCeoTeam", () => {
  it("renvoie l'équipe au format du protocole, avec busy, sans le CEO", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [
        officeFixture({
          id: "ceo-office",
          kind: "ceo",
          workingDirectory: "",
          slot: { x: 1, y: 0 },
        }),
        officeFixture({ id: "web", name: "Studio Web", workingDirectory: "site" }),
      ],
      agents: [
        agentFixture({ id: "ceo", kind: "ceo", officeId: "ceo-office" }),
        agentFixture({ id: "camille", name: "Camille", officeId: "web" }),
        agentFixture({ id: "bob", name: "Bob", officeId: "web" }),
        agentFixture({ id: "loose", name: "Seul", officeId: null }),
      ],
      tasks: [taskFixture({ agentId: "camille", officeId: "web", status: "in_progress" })],
    });
    const result = await new ListCeoTeam(world.uow, world.clock).execute();
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.value.map((m) => [m.agentId, m.busy, m.officeName, m.project])).toEqual([
      ["camille", true, "Studio Web", "site"],
      ["bob", false, "Studio Web", "site"],
    ]);
  });
});
