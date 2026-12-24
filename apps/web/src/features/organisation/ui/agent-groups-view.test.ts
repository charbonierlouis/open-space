import { describe, expect, it } from "vitest";
import {
  agentFixture,
  agentGroupFixture,
  officeFixture,
  taskFixture,
} from "@/testing/organisation-fixtures";
import {
  assignedMessage,
  availabilityLine,
  choiceLine,
  deletionView,
  describeGroupFailure,
  groupCards,
  groupChoices,
  groupOffices,
  groupsSummary,
  leavingGroupsNotice,
  memberChoices,
  toggleMember,
} from "./agent-groups-view";

const offices = [
  officeFixture({ id: "a", name: "Développement" }),
  officeFixture({ id: "b", name: "Marketing" }),
  officeFixture({ id: "ceo", name: "Bureau du CEO", kind: "ceo" }),
];
const lina = agentFixture({ id: "lina", name: "Lina", role: "Développeuse", officeId: "a" });
const sam = agentFixture({ id: "sam", name: "Sam", role: "Développeur", officeId: "a" });
const agentsByOffice = { a: [lina, sam], b: [], ceo: [] };
const devs = agentGroupFixture({
  id: "g1",
  officeId: "a",
  name: "Développeurs",
  memberIds: ["sam", "lina"],
});
const writers = agentGroupFixture({ id: "g2", officeId: "b", name: "Rédaction", memberIds: [] });

describe("lignes de disponibilité", () => {
  it.each([
    [{ members: 3, free: 1, waiting: 0 }, "3 membres, dont 1 libre", "success"],
    [{ members: 3, free: 2, waiting: 0 }, "3 membres, dont 2 libres", "success"],
    [{ members: 3, free: 3, waiting: 0 }, "3 membres, tous libres", "success"],
    [{ members: 1, free: 1, waiting: 0 }, "1 membre, libre", "success"],
    [{ members: 1, free: 0, waiting: 0 }, "1 membre, occupé", "warning"],
    [
      { members: 2, free: 0, waiting: 1 },
      "2 membres, tous occupés · 1 tâche en attente",
      "warning",
    ],
    [
      { members: 2, free: 1, waiting: 2 },
      "2 membres, dont 1 libre · 2 tâches en attente",
      "success",
    ],
    [{ members: 0, free: 0, waiting: 0 }, "Groupe vide : ajoutez un agent", "warning"],
    [
      { members: 0, free: 0, waiting: 1 },
      "Groupe vide : ajoutez un agent · 1 tâche en attente",
      "warning",
    ],
  ] as const)("gestion : %o", (availability, text, tone) => {
    expect(availabilityLine(availability)).toEqual({ text, tone });
  });

  it.each([
    [{ members: 3, free: 1, waiting: 0 }, "3 membres, dont 1 libre", false],
    [{ members: 2, free: 0, waiting: 0 }, "2 membres, aucun libre · elle attendra", false],
    [{ members: 1, free: 0, waiting: 0 }, "1 membre, pas libre · elle attendra", false],
    [{ members: 0, free: 0, waiting: 0 }, "Aucun membre : ajoutez un agent", true],
  ] as const)("choix d'un destinataire : %o", (availability, text, disabled) => {
    expect(choiceLine(availability)).toMatchObject({ text, disabled });
  });
});

describe("cartes de groupes", () => {
  const cards = (officeId: string | null = null) =>
    groupCards({ offices, agentsByOffice, groups: [devs, writers], tasks: [], officeId });

  it("bureau et membres dans l'ordre d'ajout ; filtre par bureau", () => {
    expect(cards()).toMatchObject([
      { id: "g1", name: "Développeurs", members: "Développement · Sam, Lina" },
      { id: "g2", name: "Rédaction", members: "Marketing · aucun membre" },
    ]);
    expect(cards("b").map((card) => card.id)).toEqual(["g2"]);
  });

  it("résumé : groupes et tâches sans preneur", () => {
    const waiting = taskFixture({ status: "todo", agentId: null, groupId: "g1" });
    expect(groupsSummary([devs, writers], [waiting])).toBe("2 groupes · 1 tâche en attente");
    expect(groupsSummary([devs], [])).toBe("1 groupe");
    expect(groupsSummary([], [])).toBe("Aucun groupe");
  });
});

describe("saisie", () => {
  it("le bureau du CEO n'a pas de groupe", () => {
    expect(groupOffices(offices).map((office) => office.id)).toEqual(["a", "b"]);
  });

  it("choisir puis retirer un membre ; le rang suit l'ordre retenu par le serveur", () => {
    const chosen = toggleMember(toggleMember([], "sam"), "lina");
    expect(chosen).toEqual(["sam", "lina"]);
    expect(toggleMember(chosen, "sam")).toEqual(["lina"]);
    expect(memberChoices([lina, sam], [], chosen)).toMatchObject([
      { id: "lina", detail: "Développeuse · n° 2", checked: true },
      { id: "sam", detail: "Développeur · n° 1", checked: true },
    ]);
    // Déjà membre : décoché puis recoché sans enregistrer, il garde sa place.
    expect(memberChoices([lina, sam], ["lina", "sam"], ["sam", "lina"])).toMatchObject([
      { detail: "Développeuse · n° 1" },
      { detail: "Développeur · n° 2" },
    ]);
    expect(memberChoices([agentFixture({ id: "x", role: " " })], [], [])).toMatchObject([
      { detail: "", checked: false },
    ]);
  });
});

describe("suppression", () => {
  const view = (tasks: Parameters<typeof deletionView>[1]) =>
    deletionView(devs, tasks, [lina, sam]);

  it("possible : confirmation ; les membres restent", () => {
    expect(view([taskFixture({ status: "done", groupId: "g1" })])).toEqual({
      allowed: true,
      title: "Supprimer « Développeurs » ?",
      body: "Ses membres restent dans l'équipe. Cette suppression est définitive.",
      tasks: [],
    });
  });

  it("refusée : nomme les tâches et dit où elles en sont", () => {
    const refused = view([
      taskFixture({ id: "1", title: "Tarifs", status: "todo", agentId: null, groupId: "g1" }),
      taskFixture({
        id: "2",
        title: "Panier",
        status: "in_progress",
        agentId: "lina",
        groupId: "g1",
      }),
      taskFixture({ id: "3", title: "Page", status: "review", agentId: "sam", groupId: "g1" }),
      taskFixture({ id: "4", status: "todo", groupId: null }),
    ]);
    expect(refused).toEqual({
      allowed: false,
      title: "Impossible de supprimer « Développeurs »",
      body: "3 tâches de ce groupe ne sont pas terminées. Terminez-les ou confiez-les à un autre destinataire, puis réessayez.",
      tasks: [
        { id: "1", title: "Tarifs", state: "En attente d'un agent du groupe" },
        { id: "2", title: "Panier", state: "En cours · Lina" },
        { id: "3", title: "Page", state: "À valider · Sam" },
      ],
    });
  });

  it("une seule tâche : singulier", () => {
    expect(view([taskFixture({ status: "todo", agentId: null, groupId: "g1" })]).body).toBe(
      "1 tâche de ce groupe n'est pas terminée. Terminez-la ou confiez-la à un autre destinataire, puis réessayez.",
    );
  });
});

describe("échecs et avertissement", () => {
  const rejected = (code: string, field?: string) =>
    describeGroupFailure({
      kind: "rejected",
      code,
      message: "Du serveur.",
      ...(field ? { field } : {}),
    });

  it("nom pris ou invalide : sous le champ ; le reste : message général", () => {
    expect(rejected("group_name_taken")).toEqual({
      field: "name",
      message: "Ce groupe existe déjà dans ce bureau. Choisissez un autre nom.",
    });
    expect(describeGroupFailure({ kind: "invalid", field: "name", message: "Vide." })).toEqual({
      field: "name",
      message: "Vide.",
    });
    expect(rejected("group_has_open_tasks")).toEqual({ field: null, message: "Du serveur." });
    expect(rejected("not_found")).toEqual({
      field: null,
      message: "Ce groupe n'existe plus. La liste est à jour.",
    });
    expect(describeGroupFailure({ kind: "unavailable" }).message).toMatch(/n'a pas répondu/);
    expect(describeGroupFailure({ kind: "not_ready" }).message).toMatch(/Données indisponibles/);
  });

  it("changer un membre de bureau : nomme les groupes quittés", () => {
    const tests = agentGroupFixture({
      id: "g3",
      officeId: "a",
      name: "Tests",
      memberIds: ["lina"],
    });
    expect(leavingGroupsNotice(lina, "b", [devs, tests])).toBe(
      "En changeant de bureau, Lina quittera les groupes « Développeurs » et « Tests ».",
    );
    expect(leavingGroupsNotice(sam, "b", [devs, tests])).toBe(
      "En changeant de bureau, Sam quittera le groupe « Développeurs ».",
    );
    expect(leavingGroupsNotice(lina, "a", [devs])).toBeNull();
    expect(leavingGroupsNotice(agentFixture({ id: "z" }), "b", [devs])).toBeNull();
  });
});

describe("groupe comme destinataire (#416)", () => {
  it("les groupes du bureau, avec leurs libres ; un groupe vide est montré avec sa raison", () => {
    const ghosts = agentGroupFixture({ id: "g4", officeId: "a", name: "Fantômes", memberIds: [] });
    const busy = taskFixture({ status: "in_progress", agentId: "sam" });
    expect(
      groupChoices({
        task: { officeId: "a", groupId: "g1" },
        groups: [devs, writers, ghosts],
        tasks: [busy],
      }),
    ).toEqual([
      {
        groupId: "g1",
        name: "Développeurs",
        text: "2 membres, dont 1 libre",
        tone: "success",
        disabled: false,
        current: true,
      },
      {
        groupId: "g4",
        name: "Fantômes",
        text: "Aucun membre : ajoutez un agent",
        tone: "warning",
        disabled: true,
        current: false,
      },
    ]);
  });

  it("annonce : confiée à un agent ou à un groupe", () => {
    expect(assignedMessage("Tarifs", { agent: "Lina" })).toBe("« Tarifs » est confiée à Lina.");
    expect(assignedMessage("Tarifs", { group: "Développeurs" })).toBe(
      "« Tarifs » est confiée au groupe « Développeurs » : le premier agent libre la prend.",
    );
  });
});
