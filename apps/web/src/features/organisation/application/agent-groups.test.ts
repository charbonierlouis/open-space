import { beforeEach, describe, expect, it } from "vitest";
import { recordLocks } from "../../../testing/lock-recorder";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import {
  createOrganisationWorld,
  type OrganisationWorld,
} from "../../../testing/organisation-world";
import { CloseOffice } from "./close-office";
import { CreateAgentGroup } from "./create-agent-group";
import { DeleteAgentGroup } from "./delete-agent-group";
import { DismissAgent } from "./dismiss-agent";
import { ListAgentGroups } from "./list-agent-groups";
import { MoveAgent } from "./move-agent";
import { ReviseAgent } from "./revise-agent";
import { UpdateAgentGroup } from "./update-agent-group";

// Groupes d'agents (#413) : gestion, et effets d'un départ, d'un déplacement ou d'une fermeture.

let world: OrganisationWorld;

beforeEach(async () => {
  world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture(), officeFixture({ id: "office-2", slot: { x: 1, y: 0 } })],
    agents: [
      agentFixture({ id: "ada" }),
      agentFixture({ id: "bob" }),
      agentFixture({ id: "eve", officeId: "office-2" }),
    ],
  });
});

const create = async (name: string, memberIds: string[], officeId = "office-1") => {
  const result = await new CreateAgentGroup(...world.deps).execute(officeId, { name, memberIds });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};
const members = () =>
  Object.fromEntries(world.uow.snapshot().agentGroups.map((g) => [g.name, g.memberIds]));

describe("gérer les groupes d'un bureau", () => {
  it("crée, liste dans l'ordre de création, modifie puis supprime", async () => {
    const devs = await create("Développeurs", ["bob", "ada"]);
    world.clock.advance(10);
    await create("Aides", []);
    await create("Autres", ["eve"], "office-2");
    const list = new ListAgentGroups(world.uow);
    expect(await list.execute("office-1")).toMatchObject({
      value: [{ name: "Développeurs", memberIds: ["bob", "ada"] }, { name: "Aides" }],
    });
    const update = new UpdateAgentGroup(world.uow, world.clock);
    expect(await update.execute(devs.id, { name: "Devs", memberIds: ["ada"] })).toMatchObject({
      value: { id: devs.id, name: "Devs", memberIds: ["ada"], updatedAt: 1_010 },
    });
    expect(await new DeleteAgentGroup(world.uow).execute(devs.id)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(members()).toEqual({ Aides: [], Autres: ["eve"] });
  });

  it("le même nom est permis dans un autre bureau, refusé dans le même", async () => {
    await create("Devs", []);
    await create("Devs", [], "office-2");
    expect(
      await new CreateAgentGroup(...world.deps).execute("office-1", {
        name: "devs",
        memberIds: [],
      }),
    ).toMatchObject({ error: { code: "group_name_taken" } });
  });

  it("bureau ou groupe inconnu : introuvable", async () => {
    const notFound = { ok: false, error: { code: "not_found" } };
    const draft = { name: "Devs", memberIds: [] };
    expect(await new CreateAgentGroup(...world.deps).execute("nope", draft)).toMatchObject(
      notFound,
    );
    expect(await new ListAgentGroups(world.uow).execute("nope")).toMatchObject(notFound);
    expect(
      await new UpdateAgentGroup(world.uow, world.clock).execute("nope", { name: "X" }),
    ).toMatchObject(notFound);
    expect(await new DeleteAgentGroup(world.uow).execute("nope")).toMatchObject(notFound);
  });

  it("un refus n'enregistre rien", async () => {
    const devs = await create("Devs", ["ada"]);
    const refused = await new UpdateAgentGroup(world.uow, world.clock).execute(devs.id, {
      name: "Testeurs",
      memberIds: ["eve"],
    });
    expect(refused).toMatchObject({ error: { code: "agent_not_in_office" } });
    expect(members()).toEqual({ Devs: ["ada"] });
  });
});

describe("départ, déplacement et fermeture", () => {
  beforeEach(async () => {
    await create("Devs", ["ada", "bob"]);
    await create("Relecteurs", ["ada"]);
  });

  it("déplacer un agent le retire de tous ses groupes", async () => {
    await new MoveAgent(...world.deps).execute("ada", "office-2");
    expect(members()).toEqual({ Devs: ["bob"], Relecteurs: [] });
  });

  it("retirer un agent de son bureau, ou le déplacer depuis sa fiche, aussi", async () => {
    await new MoveAgent(...world.deps).execute("bob", null);
    expect(members()).toEqual({ Devs: ["ada"], Relecteurs: ["ada"] });
    await new ReviseAgent(...world.deps).execute("ada", { changes: {}, officeId: "office-2" });
    expect(members()).toEqual({ Devs: [], Relecteurs: [] });
  });

  it("un déplacement refusé ou sans effet garde ses groupes", async () => {
    await new MoveAgent(...world.deps).execute("ada", "nope");
    await new MoveAgent(...world.deps).execute("ada", "office-1");
    expect(members()).toEqual({ Devs: ["ada", "bob"], Relecteurs: ["ada"] });
  });

  it("renvoyer un agent le retire de tous ses groupes", async () => {
    await new DismissAgent(...world.deps).execute("ada");
    expect(members()).toEqual({ Devs: ["bob"], Relecteurs: [] });
  });

  it("fermer un bureau supprime ses groupes, pas ceux des autres", async () => {
    await create("Autres", ["eve"], "office-2");
    for (const id of ["ada", "bob"]) await new DismissAgent(...world.deps).execute(id);
    expect(await new CloseOffice(...world.deps).execute("office-1")).toMatchObject({ ok: true });
    expect(members()).toEqual({ Autres: ["eve"] });
  });
});

describe("verrou de répartition pris en premier", () => {
  it("création, modification, suppression, déplacement et fiche", async () => {
    const devs = await create("Devs", ["ada"]);
    const locks: string[] = [];
    const uow = recordLocks(world.uow, locks);
    const { ids, clock } = world;
    const firstLock = async (run: Promise<unknown>) => {
      await run;
      return locks.splice(0)[0];
    };
    const draft = { name: "Testeurs", memberIds: [] };
    expect(await firstLock(new CreateAgentGroup(uow, ids, clock).execute("office-1", draft))).toBe(
      "dispatch",
    );
    expect(
      await firstLock(new UpdateAgentGroup(uow, clock).execute(devs.id, { memberIds: [] })),
    ).toBe("dispatch");
    expect(await firstLock(new DeleteAgentGroup(uow).execute(devs.id))).toBe("dispatch");
    expect(await firstLock(new MoveAgent(uow, ids, clock).execute("ada", "office-2"))).toBe(
      "dispatch",
    );
    expect(
      await firstLock(
        new ReviseAgent(uow, ids, clock).execute("ada", {
          changes: { role: "Chef" },
          officeId: "office-1",
        }),
      ),
    ).toBe("dispatch");
  });
});
