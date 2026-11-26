import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { recordLocks } from "../../../testing/lock-recorder";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { ReviseAgent } from "./revise-agent";

const setup = async (targetSeats = 3) => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [
      officeFixture(),
      officeFixture({ id: "office-2", slot: { x: 1, y: 0 }, seats: targetSeats }),
    ],
    agents: [agentFixture()],
  });
  return world;
};

describe("ReviseAgent (configuration + déplacement dans une seule transaction)", () => {
  it("applique la configuration et le déplacement ensemble", async () => {
    const world = await setup();
    const result = await new ReviseAgent(...world.deps).execute("agent-1", {
      changes: { role: "Chef" },
      officeId: "office-2",
    });
    expect(result).toMatchObject({ ok: true, value: { role: "Chef", officeId: "office-2" } });
    expect(world.uow.snapshot().activity.map((e) => e.kind)).toEqual([
      "agent.moved",
      "agent.moved",
    ]);
  });

  it("un échec du déplacement (bureau plein) ne laisse aucune modification de la configuration", async () => {
    const world = await setup(1);
    await world.put({ agents: [agentFixture({ id: "occupant", officeId: "office-2" })] });
    const before = world.uow.snapshot();
    const result = await new ReviseAgent(...world.deps).execute("agent-1", {
      changes: { role: "Chef", name: "Grace" },
      officeId: "office-2",
    });
    expect(result).toMatchObject({ ok: false, error: { code: "office_full" } });
    expect(world.uow.snapshot()).toEqual(before);
  });

  it("un bureau inconnu est refusé sans toucher à la configuration", async () => {
    const world = await setup();
    const before = world.uow.snapshot();
    expect(
      await new ReviseAgent(...world.deps).execute("agent-1", {
        changes: { role: "Chef" },
        officeId: "absent",
      }),
    ).toMatchObject({ error: { code: "unknown_reference", field: "officeId" } });
    expect(world.uow.snapshot()).toEqual(before);
  });

  it("une configuration invalide n'entraîne aucun déplacement", async () => {
    const world = await setup();
    const before = world.uow.snapshot();
    expect(
      await new ReviseAgent(...world.deps).execute("agent-1", {
        changes: { name: "" },
        officeId: "office-2",
      }),
    ).toMatchObject({ error: { code: "invalid", field: "name" } });
    expect(world.uow.snapshot()).toEqual(before);
  });

  it("sans configuration ni bureau, renvoie l'agent tel quel (not_found si inconnu)", async () => {
    const world = await setup();
    const revise = new ReviseAgent(...world.deps);
    expect(await revise.execute("agent-1", { changes: {} })).toMatchObject({
      ok: true,
      value: { id: "agent-1", officeId: "office-1" },
    });
    expect(await revise.execute("absent", { changes: {} })).toMatchObject({
      error: { code: "not_found" },
    });
  });

  it("verrouille le bureau cible avant l'agent (ordre documenté, comme MoveAgent)", async () => {
    const world = await setup();
    const locks: string[] = [];
    await new ReviseAgent(recordLocks(world.uow, locks), world.ids, world.clock).execute(
      "agent-1",
      { changes: { role: "Chef" }, officeId: "office-2" },
    );
    expect(locks.indexOf("office:office-2")).toBeLessThan(locks.indexOf("agent:agent-1"));
  });
});
