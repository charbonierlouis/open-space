import { describe, expect, it } from "vitest";
import { officeFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { HireAgent } from "./hire-agent";
import { OpenOffice } from "./open-office";
import { SeedOrganisation } from "./seed-organisation";

function seeder(world = createOrganisationWorld()) {
  return {
    world,
    seed: new SeedOrganisation(
      world.uow,
      new OpenOffice(...world.deps),
      new HireAgent(...world.deps),
    ),
  };
}

describe("SeedOrganisation", () => {
  it("crée le bureau « Open Space » (dossier open-space, 6 places)", async () => {
    const { world, seed } = seeder();
    expect(await seed.execute()).toEqual({ ok: true, value: { seeded: true } });
    expect(world.uow.snapshot().offices).toMatchObject([
      { name: "Open Space", workingDirectory: "open-space", seats: 6 },
    ]);
  });

  it("recrute trois agents dans ce bureau, aux couleurs distinctes", async () => {
    const { world, seed } = seeder();
    await seed.execute();
    const { offices, agents } = world.uow.snapshot();
    expect(agents).toHaveLength(3);
    expect(agents.every((agent) => agent.officeId === offices[0]?.id)).toBe(true);
    expect(new Set(agents.map((agent) => agent.appearance.color)).size).toBe(3);
    expect(new Set(agents.map((agent) => agent.name)).size).toBe(3);
  });

  it("configure des agents prudents : modèle par défaut, outils en lecture seule, approbations variées", async () => {
    const { world, seed } = seeder();
    await seed.execute();
    const { agents } = world.uow.snapshot();
    expect(agents.every((agent) => agent.model === "")).toBe(true);
    const readOnly = ["Glob", "Grep", "LS", "Read"];
    for (const agent of agents) {
      expect(agent.allowedTools.length).toBeGreaterThan(0);
      expect(agent.allowedTools.every((tool) => readOnly.includes(tool))).toBe(true);
    }
    const policies = new Set(agents.map((agent) => agent.toolApproval));
    expect(policies).toEqual(new Set(["auto_read_only", "ask_always"]));
  });

  it("journalise l'ouverture et les recrutements par les cas d'usage", async () => {
    const { world, seed } = seeder();
    await seed.execute();
    expect(
      world.uow
        .snapshot()
        .activity.map((entry) => entry.kind)
        .sort(),
    ).toEqual(["agent.hired", "agent.hired", "agent.hired", "office.opened"]);
  });

  it("est sans effet si un bureau existe déjà (idempotent)", async () => {
    const { world, seed } = seeder();
    await world.put({ offices: [officeFixture()] });
    expect(await seed.execute()).toEqual({ ok: true, value: { seeded: false } });
    expect(world.uow.snapshot()).toMatchObject({ agents: [], activity: [] });
    expect(world.uow.snapshot().offices).toHaveLength(1);
  });

  it("une seconde exécution ne change rien", async () => {
    const { world, seed } = seeder();
    await seed.execute();
    const before = world.uow.snapshot();
    expect(await seed.execute()).toEqual({ ok: true, value: { seeded: false } });
    expect(world.uow.snapshot()).toEqual(before);
  });
});
