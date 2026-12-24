import { describe, expect, it, vi } from "vitest";
import { AGENT_COLORS } from "../domain/agent-palette";
import { officeFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { HireAgent } from "./hire-agent";
import type { OrganisationUnitOfWork } from "./ports";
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

  it("place le bureau du seed à l'origine (0, 0), ambiance par défaut", async () => {
    const { world, seed } = seeder();
    await seed.execute();
    expect(world.uow.snapshot().offices).toMatchObject([
      { slot: { x: 0, y: 0 }, ambiance: "light_wood" },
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

  it("présente chaque agent par {{nom}} : il suit un renommage (#271)", async () => {
    const { world, seed } = seeder();
    await seed.execute();
    for (const agent of world.uow.snapshot().agents) {
      expect(agent.systemPrompt).toMatch(/^Tu es {{nom}}, /);
    }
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
    // Lecture seule vraie (#69) : aucun outil à demander, donc ni modifier ni commande possibles.
    expect(agents.every((agent) => agent.requestableTools?.length === 0)).toBe(true);
    // Politique dérivée des capacités (lecture seule : auto), plus de valeur choisie à la main.
    expect(agents.every((agent) => agent.toolApproval === "auto_read_only")).toBe(true);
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

  it("vérification, bureau et recrutements dans UNE SEULE unité de travail", async () => {
    const { world, seed } = seeder();
    const run = vi.spyOn(world.uow, "run");
    await seed.execute();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("tout ou rien : une panne au deuxième recrutement n'écrit ni bureau, ni agent, ni journal", async () => {
    const world = createOrganisationWorld();
    let saves = 0;
    const failing: OrganisationUnitOfWork = {
      run: (work) =>
        world.uow.run((tx) =>
          work({
            ...tx,
            agents: {
              ...tx.agents,
              save: async (agent) => {
                saves += 1;
                if (saves === 2) throw new Error("panne");
                await tx.agents.save(agent);
              },
            },
          }),
        ),
    };
    const seed = new SeedOrganisation(
      failing,
      new OpenOffice(...world.deps),
      new HireAgent(...world.deps),
    );
    await expect(seed.execute()).rejects.toThrow("panne");
    expect(world.uow.snapshot()).toEqual({
      offices: [],
      agents: [],
      customProfiles: [],
      workflows: [],
      workflowRuns: [],
      routines: [],
      routineSkips: [],
      agentGroups: [],
      conversations: [],
      conversationMessages: [],
      tools: [],
      tasks: [],
      activity: [],
      deliverables: [],
    });
    // Rejouable ensuite.
    saves = -10;
    expect(await seed.execute()).toEqual({ ok: true, value: { seeded: true } });
  });

  it("deux seeds concurrents ne créent qu'un bureau et trois agents", async () => {
    const world = createOrganisationWorld();
    const make = () =>
      new SeedOrganisation(world.uow, new OpenOffice(...world.deps), new HireAgent(...world.deps));
    const results = await Promise.all([make().execute(), make().execute()]);
    expect(results.map((r) => (r.ok ? r.value.seeded : null)).sort()).toEqual([false, true]);
    const { offices, agents } = world.uow.snapshot();
    expect(offices).toHaveLength(1);
    expect(agents).toHaveLength(3);
  });

  it("les couleurs de l'équipe de départ font partie de la palette de la fiche d'agent (#52)", async () => {
    const { world, seed } = seeder();
    await seed.execute();
    for (const agent of world.uow.snapshot().agents) {
      expect(AGENT_COLORS).toContain(agent.appearance.color);
    }
  });
});

describe("SeedOrganisation : bureau du CEO (#87)", () => {
  it("sème malgré le bureau du CEO, et place « Open Space » sans toucher à son emplacement", async () => {
    const { world, seed } = seeder();
    await world.put({
      offices: [
        officeFixture({
          id: "office-ceo",
          kind: "ceo",
          workingDirectory: "",
          seats: 6,
          slot: { x: 0, y: 0 },
        }),
      ],
    });
    expect(await seed.execute()).toEqual({ ok: true, value: { seeded: true } });
    const { offices } = world.uow.snapshot();
    expect(offices.map((office) => office.kind)).toEqual(["ceo", "standard"]);
    expect(offices[1]?.slot).not.toEqual({ x: 0, y: 0 });
  });
});
