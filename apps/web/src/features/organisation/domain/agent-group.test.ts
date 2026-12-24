import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import {
  createAgentGroup,
  groupAvailability,
  memberOrder,
  reviseAgentGroup,
  type AgentGroup,
} from "./agent-group";

const office = officeFixture();
const agents = [
  agentFixture({ id: "a" }),
  agentFixture({ id: "b" }),
  agentFixture({ id: "c" }),
  agentFixture({ id: "elsewhere", officeId: "office-2" }),
  agentFixture({ id: "homeless", officeId: null }),
  agentFixture({ id: "ceo", kind: "ceo", officeId: "office-ceo" }),
];
const group = (override: Partial<AgentGroup> = {}): AgentGroup => ({
  id: "group-1",
  officeId: office.id,
  name: "Développeurs",
  memberIds: ["b", "a"],
  createdAt: 1,
  updatedAt: 1,
  ...override,
});
const create = (
  draft: { name: string; memberIds: string[] },
  siblings: AgentGroup[] = [],
  target = office,
) => createAgentGroup({ id: "group-9", now: 5 }, draft, { office: target, siblings, agents });

describe("createAgentGroup (#413)", () => {
  it("crée un groupe : nom rogné, membres dans l'ordre donné", () => {
    expect(create({ name: "  Testeurs ", memberIds: ["b", "a"] })).toEqual({
      ok: true,
      value: {
        id: "group-9",
        officeId: "office-1",
        name: "Testeurs",
        memberIds: ["b", "a"],
        createdAt: 5,
        updatedAt: 5,
      },
    });
  });

  it("accepte un groupe vide", () => {
    expect(create({ name: "Testeurs", memberIds: [] })).toMatchObject({ ok: true });
  });

  it.each([
    ["vide", "   "],
    ["trop long", "x".repeat(81)],
  ])("refuse un nom %s", (_label, name) => {
    expect(create({ name, memberIds: [] })).toMatchObject({
      error: { code: "invalid", field: "name" },
    });
  });

  it("accepte un nom de 80 caractères", () => {
    expect(create({ name: "x".repeat(80), memberIds: [] })).toMatchObject({ ok: true });
  });

  it.each(["développeurs", " DÉVELOPPEURS ", "De\u0301veloppeurs"])(
    "refuse un nom déjà pris dans le bureau, sans tenir compte de la casse : « %s »",
    (name) => {
      expect(create({ name, memberIds: [] }, [group()])).toMatchObject({
        error: { code: "group_name_taken" },
      });
    },
  );

  it.each([
    ["d'un autre bureau", "elsewhere", "agent_not_in_office"],
    ["sans bureau", "homeless", "agent_not_in_office"],
    ["CEO", "ceo", "ceo_locked"],
    ["inconnu", "nobody", "unknown_reference"],
  ])("refuse un agent %s", (_label, id, code) => {
    expect(create({ name: "Testeurs", memberIds: ["a", id] })).toMatchObject({ error: { code } });
  });

  it("refuse deux fois le même agent", () => {
    expect(create({ name: "Testeurs", memberIds: ["a", "a"] })).toMatchObject({
      error: { code: "invalid", field: "memberIds" },
    });
  });

  it("refuse un groupe dans le bureau du CEO", () => {
    const ceoOffice = officeFixture({ id: "office-ceo", kind: "ceo" });
    expect(create({ name: "Direction", memberIds: [] }, [], ceoOffice)).toMatchObject({
      error: { code: "ceo_office_locked" },
    });
  });
});

describe("reviseAgentGroup (#413)", () => {
  const revise = (
    changes: { name?: string; memberIds?: string[] },
    siblings: AgentGroup[] = [group()],
  ) => reviseAgentGroup(group(), changes, { office, siblings, agents }, 9);

  it("renomme sans toucher aux membres", () => {
    expect(revise({ name: "Devs" })).toEqual({
      ok: true,
      value: group({ name: "Devs", updatedAt: 9 }),
    });
  });

  it("peut changer la seule casse de son propre nom", () => {
    expect(revise({ name: "DÉVELOPPEURS" })).toMatchObject({ value: { name: "DÉVELOPPEURS" } });
  });

  it("refuse le nom d'un autre groupe du bureau, ou un nom vide", () => {
    const siblings = [group(), group({ id: "group-2", name: "Testeurs" })];
    expect(revise({ name: "testeurs" }, siblings)).toMatchObject({
      error: { code: "group_name_taken" },
    });
    expect(revise({ name: " " })).toMatchObject({ error: { code: "invalid", field: "name" } });
  });

  it("garde l'ordre d'ajout : les membres conservés d'abord, les nouveaux à la suite", () => {
    expect(revise({ memberIds: ["c", "a", "b"] })).toMatchObject({
      value: { name: "Développeurs", memberIds: ["b", "a", "c"] },
    });
  });

  it("un membre retiré puis remis passe en dernier", () => {
    const without = revise({ memberIds: ["a"] });
    if (!without.ok) throw new Error(without.error.message);
    expect(
      reviseAgentGroup(
        without.value,
        { memberIds: ["b", "a"] },
        { office, siblings: [], agents },
        9,
      ),
    ).toMatchObject({ value: { memberIds: ["a", "b"] } });
  });

  it("peut retirer tous les membres et refuse les mêmes agents qu'à la création", () => {
    expect(revise({ memberIds: [] })).toMatchObject({ value: { memberIds: [] } });
    expect(revise({ memberIds: ["elsewhere"] })).toMatchObject({
      error: { code: "agent_not_in_office" },
    });
    expect(revise({ memberIds: ["ceo"] })).toMatchObject({ error: { code: "ceo_locked" } });
  });
});

describe("groupAvailability (#414) : qui pourrait prendre une tâche tout de suite", () => {
  const task = (id: string, override: Parameters<typeof taskFixture>[0]) =>
    taskFixture({ id, ...override });

  it("compte les membres sans tâche en cours ni tâche à faire", () => {
    const trio = group({ memberIds: ["a", "b", "c"] });
    expect(groupAvailability(trio, [])).toEqual({ members: 3, free: 3, waiting: 0 });
    expect(
      groupAvailability(trio, [
        task("1", { status: "in_progress", agentId: "a" }),
        task("2", { status: "todo", agentId: "b" }),
        task("3", { status: "done", agentId: "c" }),
        task("4", { status: "in_progress", agentId: "elsewhere" }),
      ]),
    ).toEqual({ members: 3, free: 1, waiting: 0 });
  });

  it("un agent qui attend une réponse est libre ; les tâches sans preneur attendent le groupe", () => {
    expect(
      groupAvailability(group({ memberIds: ["a"] }), [
        task("1", {
          status: "in_progress",
          agentId: "a",
          pendingQuestion: { attemptId: "x", text: "?", askedAt: 1 },
        }),
        task("2", { status: "todo", agentId: null, groupId: "group-1" }),
        task("3", { status: "in_progress", agentId: null, groupId: "group-1" }),
        task("4", { status: "todo", agentId: null, groupId: "autre" }),
        task("5", { status: "done", agentId: "b", groupId: "group-1" }),
      ]),
    ).toEqual({ members: 1, free: 1, waiting: 2 });
  });
});

describe("memberOrder (#414)", () => {
  it("les membres conservés gardent leur place, les nouveaux suivent dans l'ordre choisi", () => {
    expect(memberOrder(["b", "a"], ["c", "a", "b"])).toEqual(["b", "a", "c"]);
    expect(memberOrder([], ["c", "a"])).toEqual(["c", "a"]);
    expect(memberOrder(["b", "a"], ["a"])).toEqual(["a"]);
  });
});
