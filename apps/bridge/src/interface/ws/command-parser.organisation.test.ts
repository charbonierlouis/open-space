import {
  MAX_AGENT_ACTION_MESSAGE_LENGTH,
  MAX_ORGANISATION_FIELD_LENGTH,
  MAX_ORGANISATION_OFFICES,
  MAX_ORGANISATION_TEAM,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { parseAppCommand } from "./command-parser";

const AGENT = {
  id: "a1",
  name: "Ada",
  systemPrompt: "Tu es développeuse.",
  allowedTools: ["Read"],
  toolApproval: "ask_always",
  model: "",
};
const ORGANISATION = {
  offices: [
    { officeId: "o1", name: "Produit" },
    { officeId: "o2", name: "Ingénierie" },
  ],
  team: [
    { agentId: "a1", name: "Ada", role: "Dév", officeId: "o2" },
    { agentId: "a2", name: "Bob", role: "", officeId: "o1" },
  ],
  sourceDepth: 1,
  remainingTaskCreations: 3,
};
const assign = (organisation?: unknown) =>
  JSON.stringify({
    type: "task.assign",
    taskId: "t",
    attemptId: "at-1",
    agent: AGENT,
    workingDirectory: "projet",
    prompt: "p",
    ...(organisation === undefined ? {} : { organisation }),
  });

const rejected = (organisation: unknown) => {
  const parsed = parseAppCommand(assign(organisation));
  expect(parsed).toMatchObject({
    ok: false,
    taskId: "t",
    error: expect.stringMatching(/organisation/),
  });
};

describe("parseAppCommand — task.assign.organisation (#212)", () => {
  it("sans organisation : aucune clé organisation dans la commande", () => {
    const parsed = parseAppCommand(assign());
    expect(parsed).toMatchObject({ ok: true });
    expect(JSON.stringify(parsed)).not.toContain("organisation");
  });

  it("un contexte valide est transmis, champs superflus retirés", () => {
    const parsed = parseAppCommand(
      assign({
        ...ORGANISATION,
        extra: 1,
        team: ORGANISATION.team.map((m) => ({ ...m, secret: "x" })),
      }),
    );
    expect(parsed).toMatchObject({
      ok: true,
      command: { kind: "assign", command: { organisation: ORGANISATION } },
    });
  });

  it.each([
    ["pas un objet", "oui"],
    ["offices absents", { ...ORGANISATION, offices: undefined }],
    ["team absente", { ...ORGANISATION, team: undefined }],
    [
      "officeId en double",
      { ...ORGANISATION, offices: [ORGANISATION.offices[0], ORGANISATION.offices[0]] },
    ],
    ["officeId vide", { ...ORGANISATION, offices: [{ officeId: "", name: "x" }] }],
    ["nom de bureau vide", { ...ORGANISATION, offices: [{ officeId: "o1", name: "" }] }],
    [
      "nom de bureau trop long",
      {
        ...ORGANISATION,
        offices: [{ officeId: "o1", name: "x".repeat(MAX_ORGANISATION_FIELD_LENGTH + 1) }],
      },
    ],
    [
      "trop de bureaux",
      {
        ...ORGANISATION,
        offices: Array.from({ length: MAX_ORGANISATION_OFFICES + 1 }, (_, i) => ({
          officeId: `o${i}`,
          name: "n",
        })),
      },
    ],
    [
      "trop d'agents",
      {
        ...ORGANISATION,
        team: Array.from({ length: MAX_ORGANISATION_TEAM + 1 }, (_, i) => ({
          agentId: `a${i}`,
          name: "n",
          role: "",
          officeId: "o1",
        })),
      },
    ],
    ["agentId en double", { ...ORGANISATION, team: [ORGANISATION.team[0], ORGANISATION.team[0]] }],
    ["nom d'agent vide", { ...ORGANISATION, team: [{ ...ORGANISATION.team[0], name: "" }] }],
    [
      "rôle trop long",
      {
        ...ORGANISATION,
        team: [{ ...ORGANISATION.team[0], role: "r".repeat(MAX_ORGANISATION_FIELD_LENGTH + 1) }],
      },
    ],
    ["rôle non textuel", { ...ORGANISATION, team: [{ ...ORGANISATION.team[0], role: 3 }] }],
    [
      "bureau de l'agent hors des bureaux",
      { ...ORGANISATION, team: [{ ...ORGANISATION.team[0], officeId: "o9" }] },
    ],
    ["profondeur maximale (aucun outil)", { ...ORGANISATION, sourceDepth: 2 }],
    ["profondeur négative", { ...ORGANISATION, sourceDepth: -1 }],
    ["budget épuisé", { ...ORGANISATION, remainingTaskCreations: 0 }],
    ["budget au-delà du maximum", { ...ORGANISATION, remainingTaskCreations: 6 }],
    ["budget non entier", { ...ORGANISATION, remainingTaskCreations: 1.5 }],
    ["profondeur non numérique", { ...ORGANISATION, sourceDepth: "0" }],
  ])("contexte hors bornes (%s) : error avec taskId, aucune session", (_name, organisation) => {
    rejected(organisation);
  });

  it("accepte exactement les bornes (100 bureaux, 100 agents, textes de 255)", () => {
    const offices = Array.from({ length: MAX_ORGANISATION_OFFICES }, (_, i) => ({
      officeId: `o${i}`,
      name: "n".repeat(MAX_ORGANISATION_FIELD_LENGTH),
    }));
    const team = Array.from({ length: MAX_ORGANISATION_TEAM }, (_, i) => ({
      agentId: `a${i}`,
      name: "n".repeat(MAX_ORGANISATION_FIELD_LENGTH),
      role: "r".repeat(MAX_ORGANISATION_FIELD_LENGTH),
      officeId: "o0",
    }));
    expect(
      parseAppCommand(assign({ offices, team, sourceDepth: 0, remainingTaskCreations: 5 })),
    ).toMatchObject({ ok: true });
  });
});

const result = (over: Record<string, unknown> = {}) => ({
  kind: "create_task",
  taskId: "t9",
  taskStatus: "todo",
  officeId: "o1",
  ...over,
});
const actionResult = (outcome: unknown, requestId: unknown = "req-1") =>
  JSON.stringify({ type: "agent.action_result", requestId, outcome });

describe("parseAppCommand — agent.action_result (#212)", () => {
  it("traduit une tâche créée (champs superflus retirés)", () => {
    expect(
      parseAppCommand(actionResult({ status: "done", result: result({ extra: 1 }), x: 1 })),
    ).toEqual({
      ok: true,
      command: {
        kind: "agentActionResult",
        requestId: "req-1",
        outcome: { status: "done", result: result() },
      },
    });
  });

  it.each(["todo", "backlog"])("accepte le statut %s", (taskStatus) => {
    expect(
      parseAppCommand(actionResult({ status: "done", result: result({ taskStatus }) })),
    ).toMatchObject({ ok: true });
  });

  it("traduit un refus, message neutralisé", () => {
    expect(
      parseAppCommand(
        actionResult({ status: "refused", code: "budget_exhausted", message: "Trop\ntard\u202e" }),
      ),
    ).toEqual({
      ok: true,
      command: {
        kind: "agentActionResult",
        requestId: "req-1",
        outcome: {
          status: "refused",
          code: "budget_exhausted",
          message: "Trop[U+000A]tard[U+202E]",
        },
      },
    });
  });

  it("coupe le message à 500 caractères", () => {
    const parsed = parseAppCommand(
      actionResult({
        status: "refused",
        code: "invalid_action",
        message: "m".repeat(MAX_AGENT_ACTION_MESSAGE_LENGTH + 50),
      }),
    );
    expect(parsed).toMatchObject({
      ok: true,
      command: { outcome: { message: "m".repeat(MAX_AGENT_ACTION_MESSAGE_LENGTH) } },
    });
  });

  it("requestId hors motif : error sans requestId (illisible)", () => {
    for (const requestId of ["", "a b", "x".repeat(65), 3, undefined]) {
      const parsed = parseAppCommand(actionResult({ status: "done", result: result() }, requestId));
      expect(parsed).toMatchObject({ ok: false, error: expect.stringMatching(/requestId/) });
      expect(parsed).not.toHaveProperty("requestId");
    }
  });

  it.each([
    ["outcome absent", undefined],
    ["outcome non objet", "ok"],
    ["status inconnu", { status: "peut-être" }],
    ["done sans result", { status: "done" }],
    ["sorte inconnue", { status: "done", result: result({ kind: "start_workflow" }) }],
    ["taskStatus hors todo/backlog", { status: "done", result: result({ taskStatus: "done" }) }],
    ["taskId vide", { status: "done", result: result({ taskId: "" }) }],
    [
      "taskId trop long",
      { status: "done", result: result({ taskId: "t".repeat(MAX_ORGANISATION_FIELD_LENGTH + 1) }) },
    ],
    ["officeId vide", { status: "done", result: result({ officeId: "" }) }],
    ["officeId non textuel", { status: "done", result: result({ officeId: 4 }) }],
    ["code inconnu", { status: "refused", code: "boum", message: "m" }],
    ["code absent", { status: "refused", message: "m" }],
    ["message non textuel", { status: "refused", code: "invalid_action", message: 3 }],
    ["message absent", { status: "refused", code: "invalid_action" }],
  ])("%s : error avec requestId", (_name, outcome) => {
    expect(parseAppCommand(actionResult(outcome))).toMatchObject({
      ok: false,
      requestId: "req-1",
      error: expect.stringMatching(/agent\.action_result/),
    });
  });

  it("un code connu et unavailable sont lisibles", () => {
    expect(
      parseAppCommand(
        actionResult({ status: "refused", code: "unavailable", message: "hors ligne" }),
      ),
    ).toMatchObject({ ok: true });
  });
});
