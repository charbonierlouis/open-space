import { describe, expect, it } from "vitest";
import { recordLocks } from "../../../testing/lock-recorder";
import {
  agentFixture,
  officeFixture,
  routineFixture,
  taskFixture,
  toolFixture,
  workflowFixture,
} from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import type { Agent } from "../domain/agent";
import { DuplicateAgent, type DuplicateAgentInput } from "./duplicate-agent";

const source = (override: Partial<Agent> = {}): Agent =>
  agentFixture({
    id: "source",
    profileId: "reviewer",
    name: "Rose",
    role: "Code reviewer",
    systemPrompt: "Tu es {{nom}}.",
    requestableTools: ["Bash"],
    skillLevels: { "code-review": "auto" },
    model: "opus",
    toolAccess: { mode: "explicit", toolIds: ["docs", "browser"] },
    ...override,
  });

const choices: DuplicateAgentInput = {
  sourceId: "source",
  officeId: "office-2",
  name: "Alice",
  color: "#3b82f6",
};

const setup = async (from: Agent = source()) => {
  const world = createOrganisationWorld();
  await world.put({
    tools: [toolFixture(), toolFixture({ id: "browser", kind: "browser", name: "Navigateur" })],
    offices: [
      officeFixture(),
      officeFixture({
        id: "office-2",
        slot: { x: 1, y: 0 },
        seats: 3,
        toolAccess: { mode: "explicit", toolIds: ["docs"] },
      }),
    ],
    agents: [from],
  });
  return { world, duplicate: new DuplicateAgent(...world.deps) };
};

const agentsOf = (world: ReturnType<typeof createOrganisationWorld>) => world.uow.snapshot().agents;

describe("DuplicateAgent (#444)", () => {
  it("crée exactement un agent dans le bureau choisi, sans toucher à la source", async () => {
    const { world, duplicate } = await setup();
    const result = await duplicate.execute(choices);
    expect(result).toMatchObject({
      ok: true,
      value: {
        kind: "hired",
        profileId: null,
        name: "Alice",
        role: "Code reviewer",
        systemPrompt: "Tu es {{nom}}.",
        requestableTools: ["Bash"],
        skillLevels: { "code-review": "auto" },
        model: "opus",
        officeId: "office-2",
        appearance: { color: "#3b82f6" },
      },
    });
    expect(agentsOf(world)).toHaveLength(2);
    expect(agentsOf(world).find((agent) => agent.id === "source")).toEqual(source());
  });

  it("copie les réglages du moment de la validation, pas ceux vus à l'ouverture", async () => {
    const { world, duplicate } = await setup();
    await world.put({ agents: [source({ role: "Relecteur", skillLevels: { deploy: "never" } })] });
    expect(await duplicate.execute(choices)).toMatchObject({
      ok: true,
      value: { role: "Relecteur", skillLevels: { deploy: "never" } },
    });
  });

  it("retire les outils que le bureau n'offre pas quand l'accès n'est pas choisi", async () => {
    const { duplicate } = await setup();
    expect(await duplicate.execute(choices)).toMatchObject({
      ok: true,
      value: { toolAccess: { mode: "explicit", toolIds: ["docs"] } },
    });
  });

  it("refuse un accès choisi hors de ce que le bureau offre, sans rien créer", async () => {
    const { world, duplicate } = await setup();
    const result = await duplicate.execute({
      ...choices,
      toolAccess: { mode: "explicit", toolIds: ["browser"] },
    });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "toolIds" } });
    expect(agentsOf(world)).toHaveLength(1);
  });

  it("refuse un accès mal formé", async () => {
    const { duplicate } = await setup();
    expect(await duplicate.execute({ ...choices, toolAccess: { mode: "explicit" } })).toMatchObject(
      {
        ok: false,
        error: { code: "invalid", field: "toolIds" },
      },
    );
  });

  it("ignore tout champ de droits glissé dans la demande", async () => {
    const { duplicate } = await setup();
    const forged = {
      ...choices,
      allowedTools: ["Bash"],
      requestableTools: ["WebFetch"],
      skillLevels: { pirate: "auto" },
    } as DuplicateAgentInput;
    expect(await duplicate.execute(forged)).toMatchObject({
      ok: true,
      value: {
        allowedTools: ["Read", "Grep"],
        requestableTools: ["Bash"],
        skillLevels: { "code-review": "auto" },
      },
    });
  });

  it("journalise agent.hired pour la copie, sans copier ni toucher les tâches", async () => {
    const { world, duplicate } = await setup();
    await world.put({ tasks: [taskFixture({ agentId: "source" })] });
    const result = await duplicate.execute(choices);
    const copyId = result.ok ? result.value.id : "";
    expect(world.uow.snapshot().activity).toMatchObject([{ kind: "agent.hired", agentId: copyId }]);
    expect(world.uow.snapshot().tasks).toEqual([taskFixture({ agentId: "source" })]);
  });

  it("la copie n'hérite d'aucune tâche, routine, étape de workflow ni activité de la source", async () => {
    const { world, duplicate } = await setup();
    const workflow = workflowFixture();
    await world.put({
      tasks: [taskFixture({ agentId: "source" })],
      routines: [routineFixture({ assignee: { kind: "agent", agentId: "source" } })],
      workflows: [
        { ...workflow, steps: workflow.steps.map((step) => ({ ...step, agentId: "source" })) },
      ],
    });
    await world.uow.run((tx) =>
      tx.activity.append({
        id: "passee",
        kind: "agent.hired",
        at: 1,
        officeId: "office-1",
        agentId: "source",
        taskId: null,
        message: "Rose",
      }),
    );
    const before = world.uow.snapshot();
    const result = await duplicate.execute(choices);
    if (!result.ok) throw new Error(result.error.message);
    const after = world.uow.snapshot();
    // Hors la fiche créée et son unique entrée de journal, rien n'est écrit ni ne cite la copie.
    const { agents: _agentsBefore, activity: activityBefore, ...restBefore } = before;
    const { agents: _agentsAfter, activity: activityAfter, ...restAfter } = after;
    void _agentsBefore;
    void _agentsAfter;
    expect(restBefore.routines).toHaveLength(1);
    expect(restBefore.workflows).toHaveLength(1);
    expect(restAfter).toEqual(restBefore);
    expect(JSON.stringify(restAfter)).not.toContain(`"${result.value.id}"`);
    expect(activityAfter.slice(0, -1)).toEqual(activityBefore);
    expect(activityAfter.filter((entry) => entry.agentId === result.value.id)).toEqual([
      expect.objectContaining({ kind: "agent.hired", officeId: "office-2" }),
    ]);
  });

  it.each([
    ["porté par un agent d'un autre bureau", " ROSE "],
    ["du CEO", "ceo"],
    ["d'un profil du catalogue, sans accent", "ines"],
    ["d'un profil personnalisé", "zoe"],
  ])("refuse un nom %s (agent_name_taken), sans suffixe", async (_label, name) => {
    const { world, duplicate } = await setup();
    await world.uow.run((tx) =>
      tx.customProfiles.save({
        id: "perso-1",
        name: "Zoé",
        jobTitle: "Archiviste",
        instructions: "Classe les documents.",
        capabilities: ["read"],
        model: "sonnet",
        color: "#3b82f6",
        createdAt: 1,
      }),
    );
    expect(await duplicate.execute({ ...choices, name })).toEqual({
      ok: false,
      error: { code: "agent_name_taken", message: "Ce nom est déjà pris." },
    });
    expect(agentsOf(world)).toHaveLength(1);
  });

  it("refuse une source disparue (not_found)", async () => {
    const { world, duplicate } = await setup();
    expect(await duplicate.execute({ ...choices, sourceId: "parti" })).toEqual({
      ok: false,
      error: { code: "not_found", message: "Cet agent n'existe plus." },
    });
    expect(agentsOf(world)).toHaveLength(1);
  });

  it("refuse un bureau inconnu", async () => {
    const { duplicate } = await setup();
    expect(await duplicate.execute({ ...choices, officeId: "absent" })).toMatchObject({
      ok: false,
      error: { code: "unknown_reference", field: "officeId" },
    });
  });

  it("refuse un bureau complet, sans rien créer", async () => {
    const { world, duplicate } = await setup();
    await world.put({
      agents: ["a", "b", "c"].map((id) => agentFixture({ id, name: id, officeId: "office-2" })),
    });
    expect(await duplicate.execute(choices)).toMatchObject({
      ok: false,
      error: { code: "office_full" },
    });
    expect(agentsOf(world)).toHaveLength(4);
  });

  it("refuse une source hors périmètre (sans profil), sans rien créer", async () => {
    const { world, duplicate } = await setup(source({ profileId: null }));
    expect(await duplicate.execute(choices)).toMatchObject({
      ok: false,
      error: { code: "agent_not_duplicable" },
    });
    expect(agentsOf(world)).toHaveLength(1);
  });

  it("verrouille les noms, puis les outils, le bureau et la source", async () => {
    const { world } = await setup();
    const log: string[] = [];
    await new DuplicateAgent(recordLocks(world.uow, log), world.ids, world.clock).execute(choices);
    expect(log).toEqual(["names", "tools", "office:office-2", "agent:source"]);
  });

  it("deux duplications simultanées du même nom dans deux bureaux : une seule passe", async () => {
    const { world, duplicate } = await setup();
    const results = await Promise.all([
      duplicate.execute(choices),
      duplicate.execute({ ...choices, officeId: "office-1" }),
    ]);
    expect(results.map((r) => (r.ok ? "ok" : r.error.code)).sort()).toEqual([
      "agent_name_taken",
      "ok",
    ]);
    expect(agentsOf(world)).toHaveLength(2);
  });
});
