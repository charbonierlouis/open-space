import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { toolPolicyForLevels } from "../domain/tool-policy";
import {
  approvalBadge,
  PERMISSIONS_BADGE_PREFIX,
  UNRESTRICTED_BADGE,
  officeFilterChoices,
  reconcileFilter,
  searchEscape,
  groupEmptyMessage,
  teamEmptyMessage,
  teamBadge,
  teamGroups,
  type TeamFilter,
} from "./team-list-view";

const studio = officeFixture({ id: "a", name: "Studio Web", seats: 6 });
const data = officeFixture({ id: "b", name: "Data", seats: 3, slot: { x: 1, y: 0 } });
const vide = officeFixture({ id: "c", name: "Vide", seats: 3, slot: { x: 2, y: 0 } });
const camille = agentFixture({
  id: "1",
  name: "Camille",
  role: "Développeuse front",
  officeId: "a",
  toolApproval: "ask_always",
  appearance: { color: "#3b82f6" },
});
const eloise = agentFixture({
  id: "2",
  name: "Éloïse",
  role: "Relectrice de code",
  officeId: "a",
  toolApproval: "auto_read_only",
});
const bruno = agentFixture({ id: "3", name: "Bruno", role: "Testeur", officeId: "b" });
const offices = [studio, data, vide];
const roster = { a: [camille, eloise], b: [bruno], c: [] };
const all: TeamFilter = { query: "", officeId: null };

describe("teamGroups : agents groupés par bureau", () => {
  it("un groupe par bureau, dans l'ordre, avec « Nom · agents / postes postes »", () => {
    const groups = teamGroups(offices, roster, all);
    expect(groups.map((group) => group.countLabel)).toEqual([
      "Studio Web · 2 / 6 postes",
      "Data · 1 / 3 postes",
      "Vide · 0 / 3 postes",
    ]);
    expect(groups[0]).toMatchObject({ officeId: "a", officeName: "Studio Web" });
  });

  it("une ligne par agent : prénom, métier, initiale, couleur, fond pastel", () => {
    const [row] = teamGroups(offices, roster, all)[0]!.rows;
    expect(row).toMatchObject({
      id: "1",
      name: "Camille",
      role: "Développeuse front",
      initial: "C",
      color: "#3b82f6",
    });
    expect(row?.background).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("badge « Demande avant » (ask_always) ou « Lit librement » (auto_read_only)", () => {
    expect(approvalBadge("ask_always")).toBe("Demande avant");
    expect(approvalBadge("auto_read_only")).toBe("Lit librement");
    const rows = teamGroups(offices, roster, all)[0]!.rows;
    expect(rows.map((row) => row.badge)).toEqual(["Demande avant", "Lit librement"]);
  });

  it("le badge d'un agent restreint dit ce qu'il peut faire, pas seulement la politique (#203)", () => {
    const of = (levels: Parameters<typeof toolPolicyForLevels>[0]) =>
      teamBadge(agentFixture({ ...toolPolicyForLevels(levels) }));
    const base = { read: "auto", edit: "never", web: "never", commands: "never" } as const;
    expect(of(base)).toBe("Lit librement");
    expect(of({ ...base, edit: "ask" })).toBe("Demande avant");
    // ask_always alors que Bash s'exécute sans demande : le badge ne doit pas dire « Demande avant ».
    expect(of({ ...base, edit: "ask", commands: "auto" })).toBe("Agit sans demander");
    expect(of({ ...base, edit: "auto", commands: "auto" })).toBe("Agit sans demander");
    expect(of({ ...base, edit: "auto" })).toBe("Agit sans demander");
  });

  it("signale « non restreint » un agent embauché avant les permissions (sans liste d'outils)", () => {
    const restricted = agentFixture({ id: "r1", name: "R", officeId: "a", requestableTools: [] });
    const legacy = agentFixture({ id: "r2", name: "L", officeId: "a" });
    const rows = teamGroups([studio], { a: [restricted, legacy] }, all)[0]!.rows;
    expect(rows.map((row) => row.unrestricted)).toEqual([false, true]);
  });

  it("badge du modèle Claude sur chaque ligne, sans identifiant de version (#125)", () => {
    const models = [
      agentFixture({ id: "m1", name: "A", officeId: "a", model: "" }),
      agentFixture({ id: "m2", name: "B", officeId: "a", model: "opus" }),
      agentFixture({ id: "m3", name: "C", officeId: "a", model: "modele-hors-liste" }),
    ];
    const rows = teamGroups([studio], { a: models }, all)[0]!.rows;
    expect(rows.map((row) => row.modelBadge)).toEqual([
      "Par défaut",
      "Opus",
      "Modèle personnalisé",
    ]);
  });

  it("la recherche porte sur le prénom ou le métier, sans casse ni accents", () => {
    const byName = teamGroups(offices, roster, { ...all, query: "eloise" });
    expect(byName.flatMap((group) => group.rows.map((row) => row.name))).toEqual(["Éloïse"]);
    const byRole = teamGroups(offices, roster, { ...all, query: " TESTEUR " });
    expect(byRole.flatMap((group) => group.rows.map((row) => row.name))).toEqual(["Bruno"]);
  });

  it("avec une recherche, les bureaux sans résultat disparaissent ; le total « / postes » reste celui du bureau", () => {
    const groups = teamGroups(offices, roster, { ...all, query: "camille" });
    expect(groups).toHaveLength(1);
    expect(groups[0]?.countLabel).toBe("Studio Web · 2 / 6 postes");
  });

  it("le filtre par bureau ne garde que ce bureau (même vide, sans recherche)", () => {
    expect(
      teamGroups(offices, roster, { query: "", officeId: "b" }).map((g) => g.officeId),
    ).toEqual(["b"]);
    expect(teamGroups(offices, roster, { query: "", officeId: "c" })[0]?.rows).toEqual([]);
  });

  it("un filtre sur un bureau disparu ne montre rien", () => {
    expect(teamGroups(offices, roster, { query: "", officeId: "zzz" })).toEqual([]);
  });
});

describe("officeFilterChoices", () => {
  it("« Tous les bureaux » puis un choix par bureau", () => {
    expect(officeFilterChoices(offices)).toEqual([
      { value: "", label: "Tous les bureaux" },
      { value: "a", label: "Studio Web" },
      { value: "b", label: "Data" },
      { value: "c", label: "Vide" },
    ]);
  });
});

describe("teamEmptyMessage", () => {
  it("aucun agent du tout : invite à embaucher", () => {
    expect(teamEmptyMessage(all, 0, 0)).toBe(
      "Personne dans l'équipe pour l'instant. Embauchez un premier agent depuis la Boutique.",
    );
  });

  it("recherche sans résultat", () => {
    expect(teamEmptyMessage({ query: " zed ", officeId: null }, 3, 0)).toBe(
      "Aucun agent ne correspond à « zed ».",
    );
  });

  it("bureau filtré sans agent", () => {
    expect(teamEmptyMessage({ query: "", officeId: "c" }, 3, 0)).toBe(
      "Aucun agent dans ce bureau pour l'instant.",
    );
  });

  it("rien à dire quand des lignes sont affichées", () => {
    expect(teamEmptyMessage(all, 3, 3)).toBeNull();
  });
});

describe("reconcileFilter : le filtre ne survit pas à un bureau fermé", () => {
  it("garde le filtre quand le bureau existe encore", () => {
    const filter: TeamFilter = { query: "ada", officeId: "b" };
    expect(reconcileFilter(filter, offices)).toBe(filter);
  });

  it("remet le bureau à « tous » quand il n'existe plus, en gardant la recherche", () => {
    expect(reconcileFilter({ query: "ada", officeId: "zzz" }, offices)).toEqual({
      query: "ada",
      officeId: null,
    });
  });

  it("sans filtre de bureau, rien ne change", () => {
    const filter: TeamFilter = { query: "", officeId: null };
    expect(reconcileFilter(filter, offices)).toBe(filter);
  });
});

describe("Échap dans la recherche", () => {
  it("vide la recherche non vide sans fermer le tiroir", () => {
    expect(searchEscape("ada")).toBe("clear");
  });

  it("laisse le tiroir se fermer quand la recherche est vide", () => {
    expect(searchEscape("")).toBe("close");
  });
});

describe("constat 6 : le message vide n'apparaît qu'une fois", () => {
  const groupOf = (filter: TeamFilter) =>
    teamGroups(offices, roster, filter).find((g) => g.officeId === "c")!;

  it("bureau filtré vide : le message de la liste suffit, pas celui du groupe", () => {
    const filter: TeamFilter = { query: "", officeId: "c" };
    const listMessage = teamEmptyMessage(filter, 3, 0);
    expect(listMessage).not.toBeNull();
    expect(groupEmptyMessage(groupOf(filter), listMessage)).toBeNull();
  });

  it("sans filtre, un bureau vide dit qu'il n'a personne", () => {
    expect(groupEmptyMessage(groupOf(all), null)).toBe("Aucun agent pour l'instant.");
  });
});

describe("badge « Non restreint » dit en texte (#185)", () => {
  it("le badge porte le préfixe « Permissions : » pour les lecteurs d'écran", () => {
    expect(PERMISSIONS_BADGE_PREFIX).toBe("Permissions : ");
    expect(UNRESTRICTED_BADGE).toBe("Non restreint");
  });
});
