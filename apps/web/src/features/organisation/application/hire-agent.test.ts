import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import type { AgentHire } from "../domain/agent";
import { HireAgent } from "./hire-agent";
import { ProfileAlreadyHiredError, type OrganisationUnitOfWork } from "./ports";

const draft: AgentHire = {
  name: "Ada",
  role: "Développeuse",
  systemPrompt: "",
  capabilities: ["read"],
  model: "",
  appearance: { color: "#112233" },
};

describe("HireAgent", () => {
  it("recrute dans un bureau et journalise agent.hired", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()] });
    const result = await new HireAgent(...world.deps).execute({ ...draft, officeId: "office-1" });
    expect(result).toMatchObject({
      ok: true,
      value: { id: "id-1", officeId: "office-1", name: "Ada" },
    });
    expect(world.uow.snapshot().activity).toMatchObject([
      { kind: "agent.hired", agentId: "id-1", officeId: "office-1" },
    ]);
  });

  it("recrute un agent sans bureau", async () => {
    const world = createOrganisationWorld();
    const result = await new HireAgent(...world.deps).execute({ ...draft, officeId: null });
    expect(result).toMatchObject({ ok: true, value: { officeId: null } });
  });

  it("refuse une entrée invalide", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()] });
    expect(
      await new HireAgent(...world.deps).execute({ ...draft, name: "", officeId: "office-1" }),
    ).toMatchObject({ error: { code: "invalid", field: "name" } });
    expect(world.uow.snapshot().agents).toEqual([]);
  });

  it("refuse un bureau inexistant (unknown_reference)", async () => {
    const world = createOrganisationWorld();
    expect(
      await new HireAgent(...world.deps).execute({ ...draft, officeId: "absent" }),
    ).toMatchObject({ error: { code: "unknown_reference", field: "officeId" } });
  });

  it("refuse un bureau plein", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture({ seats: 3 })],
      agents: [agentFixture({ id: "a1" }), agentFixture({ id: "a2" }), agentFixture({ id: "a3" })],
    });
    expect(
      await new HireAgent(...world.deps).execute({ ...draft, officeId: "office-1" }),
    ).toMatchObject({ error: { code: "office_full" } });
  });

  it("deux recrutements concurrents sur la dernière place : un seul réussit", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture({ seats: 3 })],
      agents: [agentFixture({ id: "a1" }), agentFixture({ id: "a2" })],
    });
    const hire = new HireAgent(...world.deps);
    const results = await Promise.all([
      hire.execute({ ...draft, name: "Bob", officeId: "office-1" }),
      hire.execute({ ...draft, name: "Cléo", officeId: "office-1" }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ error: { code: "office_full" } });
    const snapshot = world.uow.snapshot();
    expect(snapshot.agents).toHaveLength(3);
    expect(snapshot.activity.filter((e) => e.kind === "agent.hired")).toHaveLength(1);
  });

  it("rend le nom unique dans le bureau cible : « Ada », « Ada (2) », « Ada (3) »", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture({ seats: 5 })] });
    const hire = new HireAgent(...world.deps);
    const names: string[] = [];
    for (let n = 0; n < 3; n += 1) {
      const result = await hire.execute({ ...draft, officeId: "office-1" });
      expect(result.ok).toBe(true);
      if (result.ok) names.push(result.value.name);
    }
    expect(names).toEqual(["Ada", "Ada (2)", "Ada (3)"]);
    expect((await world.uow.run((tx) => tx.agents.list())).map((agent) => agent.name)).toEqual(
      names,
    );
  });

  it("n'applique l'unicité qu'au bureau cible et laisse les agents sans bureau inchangés", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [
        officeFixture({ id: "office-1" }),
        officeFixture({ id: "office-2", slot: { x: 1, y: 0 } }),
      ],
      agents: [agentFixture({ id: "a1", officeId: "office-1", name: "ada" })],
    });
    const hire = new HireAgent(...world.deps);
    expect(await hire.execute({ ...draft, officeId: "office-2" })).toMatchObject({
      value: { name: "Ada" },
    });
    expect(await hire.execute({ ...draft, officeId: "office-1" })).toMatchObject({
      value: { name: "Ada (2)" },
    });
    expect(await hire.execute({ ...draft, officeId: null })).toMatchObject({
      value: { name: "Ada" },
    });
    expect(await hire.execute({ ...draft, officeId: null })).toMatchObject({
      value: { name: "Ada" },
    });
  });
});

describe("HireAgent : bureau du CEO (#87)", () => {
  it("refuse d'embaucher dans le bureau du CEO, sans rien écrire", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture({ id: "office-ceo", kind: "ceo", workingDirectory: "", seats: 6 })],
    });
    const result = await new HireAgent(...world.deps).execute({ ...draft, officeId: "office-ceo" });
    expect(result).toMatchObject({ ok: false, error: { code: "ceo_office_no_hiring" } });
    expect(world.uow.snapshot()).toMatchObject({ agents: [], activity: [] });
  });
});

describe("HireAgent : un profil n'est embauché qu'une fois par entreprise (#299)", () => {
  const profiled = { ...draft, profileId: "designer" };

  it("refuse un profil déjà présent, même dans un autre bureau, sans créer d'agent", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [
        officeFixture({ id: "office-1" }),
        officeFixture({ id: "office-2", slot: { x: 1, y: 0 } }),
      ],
    });
    const hire = new HireAgent(...world.deps);
    expect(await hire.execute({ ...profiled, officeId: "office-1" })).toMatchObject({
      ok: true,
      value: { profileId: "designer" },
    });
    const second = await hire.execute({ ...profiled, officeId: "office-2" });
    expect(second).toMatchObject({ ok: false, error: { code: "profile_already_hired" } });
    expect(world.uow.snapshot().agents).toHaveLength(1);
    expect(world.uow.snapshot().activity).toHaveLength(1);
  });

  it("traduit la violation de l'index unique (course entre deux bureaux) en profile_already_hired", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()] });
    const [uow, ids, clock] = world.deps;
    // Comme Postgres : la lecture ne voit pas encore l'autre embauche, l'écriture viole l'index.
    const racing: OrganisationUnitOfWork = {
      run: (work) =>
        uow.run((tx) =>
          work({
            ...tx,
            agents: {
              ...tx.agents,
              list: async () => [],
              save: async () => {
                throw new ProfileAlreadyHiredError();
              },
            },
          }),
        ),
    };
    const result = await new HireAgent(racing, ids, clock).execute({
      ...profiled,
      officeId: "office-1",
    });
    expect(result).toMatchObject({ ok: false, error: { code: "profile_already_hired" } });
  });

  it("réembaucher après un renvoi réussit", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()] });
    const hire = new HireAgent(...world.deps);
    const first = await hire.execute({ ...profiled, officeId: "office-1" });
    if (!first.ok) throw new Error("embauche attendue");
    await world.uow.run((tx) => tx.agents.delete(first.value.id));
    expect(await hire.execute({ ...profiled, officeId: "office-1" })).toMatchObject({ ok: true });
  });

  it("deux agents sans profil cohabitent (personnalisés)", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()] });
    const hire = new HireAgent(...world.deps);
    expect(await hire.execute({ ...draft, officeId: "office-1" })).toMatchObject({ ok: true });
    expect(await hire.execute({ ...draft, officeId: "office-1" })).toMatchObject({ ok: true });
  });
});
