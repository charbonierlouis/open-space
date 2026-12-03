import { describe, expect, it } from "vitest";
import {
  agentFixture,
  officeFixture,
  taskFixture,
  toolFixture,
} from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { MoveAgent } from "./move-agent";

const twoOffices = () => [
  officeFixture(),
  officeFixture({ id: "office-2", slot: { x: 1, y: 0 }, seats: 3 }),
];

describe("MoveAgent", () => {
  it("déplace vers un autre bureau : journal du bureau de départ ET de celui d'arrivée", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [
        officeFixture({ name: "Siège" }),
        officeFixture({ id: "office-2", slot: { x: 1, y: 0 }, name: "Annexe" }),
      ],
      agents: [agentFixture()],
    });
    const result = await new MoveAgent(...world.deps).execute("agent-1", "office-2");
    expect(result).toMatchObject({ ok: true, value: { officeId: "office-2" } });
    const entries = world.uow.snapshot().activity;
    expect(entries).toMatchObject([
      { kind: "agent.moved", agentId: "agent-1", officeId: "office-1", at: 1000 },
      { kind: "agent.moved", agentId: "agent-1", officeId: "office-2", at: 1001 },
    ]);
    expect(entries[0]?.message).toContain("Annexe");
    expect(entries[1]?.message).toContain("Siège");
    // Le journal du bureau de départ montre bien le départ.
    expect(
      await world.uow.run((tx) => tx.activity.list({ officeId: "office-1", limit: 10 })),
    ).toHaveLength(1);
  });

  it("retirer l'agent de son bureau ne journalise que le départ, l'affecter à un bureau que l'arrivée", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: twoOffices(), agents: [agentFixture()] });
    const move = new MoveAgent(...world.deps);
    await move.execute("agent-1", null);
    expect(world.uow.snapshot().activity).toMatchObject([
      { kind: "agent.moved", officeId: "office-1" },
    ]);
    await move.execute("agent-1", "office-2");
    expect(world.uow.snapshot().activity).toHaveLength(2);
    expect(world.uow.snapshot().activity[1]).toMatchObject({ officeId: "office-2" });
  });

  it("peut retirer l'agent de son bureau (null)", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: twoOffices(), agents: [agentFixture()] });
    expect(await new MoveAgent(...world.deps).execute("agent-1", null)).toMatchObject({
      ok: true,
      value: { officeId: null },
    });
  });

  it("ne fait rien (ni écriture ni journal) si l'agent est déjà dans ce bureau", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: twoOffices(),
      agents: [agentFixture({ id: "a1" }), agentFixture({ id: "a2" }), agentFixture({ id: "a3" })],
    });
    expect(await new MoveAgent(...world.deps).execute("a1", "office-1")).toMatchObject({
      ok: true,
      value: { officeId: "office-1", updatedAt: 1 },
    });
    expect(world.uow.snapshot().activity).toEqual([]);
  });

  it("renvoie not_found pour un agent inconnu et unknown_reference pour un bureau inconnu", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: twoOffices(), agents: [agentFixture()] });
    const move = new MoveAgent(...world.deps);
    expect(await move.execute("absent", "office-2")).toMatchObject({
      error: { code: "not_found" },
    });
    expect(await move.execute("agent-1", "absent")).toMatchObject({
      error: { code: "unknown_reference", field: "officeId" },
    });
  });

  it("refuse un bureau cible plein", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: twoOffices(),
      agents: [
        agentFixture(),
        agentFixture({ id: "b1", officeId: "office-2" }),
        agentFixture({ id: "b2", officeId: "office-2" }),
        agentFixture({ id: "b3", officeId: "office-2" }),
      ],
    });
    expect(await new MoveAgent(...world.deps).execute("agent-1", "office-2")).toMatchObject({
      error: { code: "office_full" },
    });
  });

  it("refuse si l'agent a des tâches ouvertes, mais pas si elles sont en review ou done", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: twoOffices(),
      agents: [agentFixture()],
      tasks: [taskFixture({ id: "t1", status: "todo" })],
    });
    expect(await new MoveAgent(...world.deps).execute("agent-1", "office-2")).toMatchObject({
      error: { code: "agent_has_open_tasks" },
    });

    const calm = createOrganisationWorld();
    await calm.put({
      offices: twoOffices(),
      agents: [agentFixture()],
      tasks: [
        taskFixture({ id: "t1", status: "review" }),
        taskFixture({ id: "t2", status: "done" }),
      ],
    });
    expect(await new MoveAgent(...calm.deps).execute("agent-1", "office-2")).toMatchObject({
      ok: true,
    });
  });

  it("deux déplacements concurrents vers la dernière place : un seul réussit", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [
        officeFixture({ id: "office-1", seats: 3 }),
        officeFixture({ id: "office-2", slot: { x: 1, y: 0 }, seats: 3 }),
      ],
      agents: [
        agentFixture({ id: "b1", officeId: "office-2" }),
        agentFixture({ id: "b2", officeId: "office-2" }),
        agentFixture({ id: "a1", officeId: "office-1" }),
        agentFixture({ id: "a2", officeId: "office-1" }),
      ],
    });
    const move = new MoveAgent(...world.deps);
    const results = await Promise.all([
      move.execute("a1", "office-2"),
      move.execute("a2", "office-2"),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });
});

describe("MoveAgent : CEO (#87)", () => {
  const setupCeo = async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [
        officeFixture(),
        officeFixture({
          id: "office-ceo",
          kind: "ceo",
          workingDirectory: "",
          seats: 6,
          slot: { x: 1, y: 0 },
        }),
      ],
      agents: [
        agentFixture(),
        agentFixture({ id: "agent-ceo", kind: "ceo", officeId: "office-ceo", allowedTools: [] }),
      ],
    });
    return world;
  };

  it("refuse d'envoyer un agent dans le bureau du CEO", async () => {
    const world = await setupCeo();
    expect(await new MoveAgent(...world.deps).execute("agent-1", "office-ceo")).toMatchObject({
      ok: false,
      error: { code: "ceo_office_no_hiring" },
    });
    expect(world.uow.snapshot().agents[0]).toMatchObject({ officeId: "office-1" });
  });

  it("refuse de déplacer le CEO, même vers aucun bureau", async () => {
    const world = await setupCeo();
    expect(await new MoveAgent(...world.deps).execute("agent-ceo", "office-1")).toMatchObject({
      ok: false,
      error: { code: "ceo_locked" },
    });
    expect(await new MoveAgent(...world.deps).execute("agent-ceo", null)).toMatchObject({
      ok: false,
      error: { code: "ceo_locked" },
    });
  });
});

describe("MoveAgent : accès aux outils (#116)", () => {
  const A = toolFixture({ id: "a" });
  const B = toolFixture({ id: "b" });
  const C = toolFixture({ id: "c" });
  const explicit = (...toolIds: string[]) => ({ mode: "explicit" as const, toolIds });
  const moved = async (
    agentAccess: ReturnType<typeof explicit> | { mode: "inherit" },
    target: ReturnType<typeof officeFixture>,
    to: string | null = "office-2",
  ) => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [A, B, C],
      offices: [officeFixture(), target],
      agents: [agentFixture({ toolAccess: agentAccess })],
    });
    const result = await new MoveAgent(...world.deps).execute("agent-1", to);
    expect(result.ok).toBe(true);
    return world.uow.snapshot().agents[0]?.toolAccess;
  };
  const target = (toolAccess: ReturnType<typeof explicit> | { mode: "inherit" }) =>
    officeFixture({ id: "office-2", slot: { x: 1, y: 0 }, toolAccess });

  it("une sélection explicite est intersectée avec celle du nouveau bureau (jamais refusée)", async () => {
    expect(await moved(explicit("a", "b"), target(explicit("b", "c")))).toEqual(explicit("b"));
  });

  it("une sélection explicite déjà incluse reste telle quelle", async () => {
    expect(await moved(explicit("a"), target(explicit("a", "b")))).toEqual(explicit("a"));
  });

  it("un bureau en inherit autorise toute l'entreprise : la sélection reste", async () => {
    expect(await moved(explicit("a", "c"), target({ mode: "inherit" }))).toEqual(
      explicit("a", "c"),
    );
  });

  it("un agent en inherit reste en inherit (il suit son nouveau bureau)", async () => {
    expect(await moved({ mode: "inherit" }, target(explicit("a")))).toEqual({ mode: "inherit" });
  });

  it("sans bureau, la sélection n'est limitée que par l'entreprise", async () => {
    expect(await moved(explicit("a", "z"), target({ mode: "inherit" }), null)).toEqual(
      explicit("a"),
    );
  });
});
