import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import {
  ensureAgentIdle,
  ensureAgentMayBeDismissed,
  ensureOfficeMayClose,
  ensureNoTaskEngaged,
  ensureOfficeCanClose,
  ensureProfileNotHired,
  ensureSeatAvailable,
  ensureSeatsCoverHeadcount,
  freeSeats,
} from "./staffing";

describe("ensureSeatAvailable", () => {
  it("accepte tant que l'effectif est sous les places", () => {
    expect(ensureSeatAvailable({ seats: 3 }, 2).ok).toBe(true);
  });
  it("refuse un bureau plein", () => {
    expect(ensureSeatAvailable({ seats: 3 }, 3)).toMatchObject({
      ok: false,
      error: { code: "office_full" },
    });
  });
});

describe("ensureSeatsCoverHeadcount", () => {
  it("accepte des places égales à l'effectif", () => {
    expect(ensureSeatsCoverHeadcount(4, 4).ok).toBe(true);
  });
  it("refuse de réduire les places sous l'effectif", () => {
    expect(ensureSeatsCoverHeadcount(3, 4)).toMatchObject({
      ok: false,
      error: { code: "seats_below_headcount" },
    });
    const refused = ensureSeatsCoverHeadcount(3, 4);
    expect(!refused.ok && refused.error.message).toMatch(/postes/);
  });
});

describe("ensureOfficeCanClose", () => {
  it("accepte un bureau vide", () => {
    expect(ensureOfficeCanClose({ agents: 0, tasks: 0 }).ok).toBe(true);
  });
  it.each([
    [1, 0],
    [0, 1],
  ])("refuse avec %i agent(s) et %i tâche(s)", (agents, tasks) => {
    expect(ensureOfficeCanClose({ agents, tasks })).toMatchObject({
      ok: false,
      error: { code: "office_not_empty" },
    });
  });
});

describe("ensureAgentIdle", () => {
  it("accepte un agent sans tâche ouverte", () => {
    expect(ensureAgentIdle(0).ok).toBe(true);
  });
  it("refuse un agent ayant des tâches ouvertes", () => {
    expect(ensureAgentIdle(2)).toMatchObject({
      ok: false,
      error: { code: "agent_has_open_tasks" },
    });
  });
});

describe("ensureNoTaskEngaged", () => {
  it("accepte quand aucune tâche n'est engagée", () => {
    expect(ensureNoTaskEngaged(0).ok).toBe(true);
  });
  it("refuse (task_in_progress) dès qu'une tâche est engagée", () => {
    expect(ensureNoTaskEngaged(1)).toMatchObject({
      ok: false,
      error: { code: "task_in_progress" },
    });
  });
});

describe("ensureNoTaskEngaged : vocabulaire « projet » (#44)", () => {
  it("parle du projet, pas du dossier de travail, et garde son code d'erreur", () => {
    const result = ensureNoTaskEngaged(1);
    if (result.ok) throw new Error("refus attendu");
    expect(result.error.code).toBe("task_in_progress");
    expect(result.error.message).toMatch(/^Le projet /);
    expect(result.error.message).not.toMatch(/dossier de travail/);
  });
});

describe("freeSeats", () => {
  it("compte les postes sans agent (places − effectif)", () => {
    expect(freeSeats({ seats: 6 }, 2)).toBe(4);
    expect(freeSeats({ seats: 3 }, 3)).toBe(0);
  });
  it("ne descend jamais sous zéro (effectif excédentaire lu en base)", () => {
    expect(freeSeats({ seats: 3 }, 5)).toBe(0);
  });
});

describe("ensureOfficeMayClose : fermer un bureau", () => {
  const empty = { agents: 0, tasks: 0 };

  it("accepte un bureau standard vide", () => {
    expect(ensureOfficeMayClose(officeFixture(), empty).ok).toBe(true);
  });
  it("refuse un bureau standard qui n'est pas vide", () => {
    expect(ensureOfficeMayClose(officeFixture(), { agents: 1, tasks: 0 })).toMatchObject({
      ok: false,
      error: { code: "office_not_empty" },
    });
  });
  it("refuse toujours le bureau du CEO, même vide", () => {
    expect(ensureOfficeMayClose(officeFixture({ kind: "ceo" }), empty)).toMatchObject({
      ok: false,
      error: { code: "ceo_office_locked" },
    });
  });
});

describe("ensureAgentMayBeDismissed : renvoyer un agent", () => {
  it("accepte un agent embauché sans tâche ouverte", () => {
    expect(ensureAgentMayBeDismissed(agentFixture(), 0).ok).toBe(true);
  });
  it("refuse un agent ayant des tâches ouvertes", () => {
    expect(ensureAgentMayBeDismissed(agentFixture(), 1)).toMatchObject({
      ok: false,
      error: { code: "agent_has_open_tasks" },
    });
  });
  it("refuse toujours le CEO", () => {
    expect(ensureAgentMayBeDismissed(agentFixture({ kind: "ceo" }), 0)).toMatchObject({
      ok: false,
      error: { code: "ceo_locked" },
    });
  });
});

describe("ensureProfileNotHired (#299)", () => {
  const colleagues = [
    agentFixture({ id: "a1", profileId: "designer" }),
    agentFixture({ id: "a2", profileId: null }),
  ];

  it("refuse un profil déjà embauché dans l'entreprise (409 profile_already_hired)", () => {
    expect(ensureProfileNotHired("designer", colleagues)).toMatchObject({
      ok: false,
      error: { code: "profile_already_hired", message: expect.stringContaining("déjà") },
    });
  });

  it("accepte un autre profil", () => {
    expect(ensureProfileNotHired("reviewer", colleagues).ok).toBe(true);
  });

  it("ne limite pas les agents sans profil (agent personnalisé, agent d'avant)", () => {
    expect(ensureProfileNotHired(null, colleagues).ok).toBe(true);
  });
});
