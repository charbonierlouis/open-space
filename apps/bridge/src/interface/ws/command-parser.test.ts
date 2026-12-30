import {
  MAX_CEO_BRIEF_DESCRIPTION_LENGTH,
  MAX_CEO_BRIEF_FIELD_LENGTH,
  MAX_CEO_BRIEF_TITLE_LENGTH,
  MAX_CEO_TEAM_SIZE,
} from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import { parseAppCommand } from "./command-parser";

const AGENT = {
  id: "a1",
  name: "Ada",
  systemPrompt: "Tu es développeuse.",
  allowedTools: ["Read", "Edit"],
  toolApproval: "auto_read_only",
  model: "",
};
const ASSIGN = {
  type: "task.assign",
  taskId: "t",
  attemptId: "at-1",
  agent: AGENT,
  workingDirectory: "projet",
  prompt: "p",
};

/** Spécification de session attendue pour l'agent `AGENT` (le nom d'affichage n'en fait pas partie). */
const SPEC = {
  agentId: "a1",
  systemPrompt: "Tu es développeuse.",
  model: "",
  allowedTools: ["Read", "Edit"],
  toolApproval: "auto_read_only",
  workingDirectory: "projet",
};

describe("parseAppCommand", () => {
  it("traduit les commandes valides en commandes applicatives", () => {
    const cases: Array<[unknown, unknown]> = [
      [
        { type: "app.hello", protocolVersion: 1, token: "t" },
        { kind: "hello", protocolVersion: 1, token: "t" },
      ],
      [
        { type: "app.hello", protocolVersion: 1, token: "" },
        { kind: "hello", protocolVersion: 1, token: "" },
      ],
      [
        {
          type: "task.assign",
          taskId: "t1",
          attemptId: "9f1c-A_b",
          agent: AGENT,
          workingDirectory: "projet",
          prompt: "fais ceci",
        },
        {
          kind: "assign",
          command: {
            taskId: "t1",
            attemptId: "9f1c-A_b",
            prompt: "fais ceci",
            spec: SPEC,
            stepKind: "work",
          },
        },
      ],
      [
        { type: "agent.interrupt", agentId: "a1" },
        { kind: "interrupt", agentId: "a1" },
      ],
      [
        { type: "permission.response", requestId: "r1", allow: false },
        { kind: "respond", requestId: "r1", allow: false },
      ],
      [
        { type: "permission.response", requestId: "r1", allow: false, message: "pas en prod" },
        { kind: "respond", requestId: "r1", allow: false, message: "pas en prod" },
      ],
      [
        {
          type: "task.assign",
          taskId: "t2",
          attemptId: "b",
          agent: { ...AGENT, toolApproval: "ask_always" },
          workingDirectory: "p",
          prompt: "x",
        },
        {
          kind: "assign",
          command: {
            taskId: "t2",
            attemptId: "b",
            prompt: "x",
            stepKind: "work",
            spec: { ...SPEC, toolApproval: "ask_always", workingDirectory: "p" },
          },
        },
      ],
    ];
    for (const [wire, command] of cases) {
      expect(parseAppCommand(JSON.stringify(wire))).toEqual({ ok: true, command });
    }
  });

  it("retire les champs superflus", () => {
    const result = parseAppCommand(JSON.stringify({ type: "agent.interrupt", agentId: "a", x: 1 }));
    expect(result).toEqual({ ok: true, command: { kind: "interrupt", agentId: "a" } });
  });

  it("retire les champs superflus de la config d'agent", () => {
    const result = parseAppCommand(
      JSON.stringify({ ...ASSIGN, agent: { ...AGENT, role: "dev", officeId: "o1" } }),
    );
    expect(result).toEqual({
      ok: true,
      command: {
        kind: "assign",
        command: { taskId: "t", attemptId: "at-1", prompt: "p", spec: SPEC, stepKind: "work" },
      },
    });
  });

  it("accepte un outil MCP dont le serveur contient un tiret", () => {
    const result = parseAppCommand(
      JSON.stringify({
        ...ASSIGN,
        agent: { ...AGENT, allowedTools: ["mcp__my-server__search", "Read"] },
      }),
    );
    expect(result).toMatchObject({
      ok: true,
      command: {
        kind: "assign",
        command: { spec: { allowedTools: ["mcp__my-server__search", "Read"] } },
      },
    });
  });

  it.each(["-Read", "--help", "-", "mcp__s__t t"])(
    "refuse le nom d'outil %j (jamais d'option de CLI)",
    (tool) => {
      expect(
        parseAppCommand(JSON.stringify({ ...ASSIGN, agent: { ...AGENT, allowedTools: [tool] } }))
          .ok,
      ).toBe(false);
    },
  );

  it("accepte un attemptId de 64 caractères (limite) et le transporte tel quel", () => {
    const attemptId = "a".repeat(64);
    expect(parseAppCommand(JSON.stringify({ ...ASSIGN, attemptId }))).toMatchObject({
      ok: true,
      command: { kind: "assign", command: { attemptId } },
    });
  });

  it.each([
    ["absent", undefined],
    ["vide", ""],
    ["trop long (65)", "a".repeat(65)],
    ["avec un espace", "a b"],
    ["avec un point", "a.b"],
    ["avec une barre oblique", "a/b"],
    ["avec un retour à la ligne", "ab\n"],
    ["avec un caractère accentué", "tentativé"],
    ["numérique", 42],
    ["nul", null],
    ["objet", { id: "x" }],
  ])("refuse un task.assign dont l'attemptId est %s, en nommant la tâche", (_label, attemptId) => {
    const result = parseAppCommand(JSON.stringify({ ...ASSIGN, attemptId }));
    expect(result).toEqual({
      ok: false,
      error: expect.stringContaining("attemptId"),
      taskId: "t",
    });
  });

  it("task.assign : stepKind absent vaut work, work et check sont transmis", () => {
    for (const [wire, expected] of [
      [undefined, "work"],
      ["work", "work"],
      ["check", "check"],
    ] as const) {
      const result = parseAppCommand(JSON.stringify({ ...ASSIGN, stepKind: wire }));
      expect(result).toMatchObject({
        ok: true,
        command: { kind: "assign", command: { stepKind: expected } },
      });
    }
  });

  it.each(["review", "", "CHECK", 1, null, {}, ["check"]])(
    "task.assign : stepKind %j hors STEP_KINDS → erreur nommant la tâche",
    (stepKind) => {
      expect(parseAppCommand(JSON.stringify({ ...ASSIGN, stepKind }))).toEqual({
        ok: false,
        error: expect.stringContaining("stepKind"),
        taskId: "t",
      });
    },
  );

  it("refuse un JSON cassé", () => {
    expect(parseAppCommand("{pas du json")).toEqual({ ok: false, error: "JSON invalide" });
  });

  it.each(["null", "42", '"texte"', "[]", "true"])("refuse un message non objet : %s", (raw) => {
    expect(parseAppCommand(raw).ok).toBe(false);
  });

  it("refuse un type inconnu ou absent", () => {
    expect(parseAppCommand('{"type":"rm.rf"}').ok).toBe(false);
    expect(parseAppCommand("{}").ok).toBe(false);
    expect(parseAppCommand('{"type":42}').ok).toBe(false);
    // Un type de l'autre sens (événement du bridge) n'est pas une commande.
    expect(parseAppCommand('{"type":"bridge.hello"}').ok).toBe(false);
  });

  it.each([
    { type: "app.hello", token: "t" },
    { type: "app.hello", protocolVersion: "1", token: "t" },
    { type: "app.hello", protocolVersion: 1 },
    { type: "app.hello", protocolVersion: 1, token: 5 },
    // Ancienne forme (protocole v1).
    { type: "task.assign", taskId: "t", agentId: "a", prompt: "p" },
    { ...ASSIGN, prompt: "" },
    { ...ASSIGN, taskId: 1 },
    { ...ASSIGN, workingDirectory: "" },
    { ...ASSIGN, workingDirectory: undefined },
    { ...ASSIGN, agent: undefined },
    { ...ASSIGN, agent: { ...AGENT, id: "" } },
    { ...ASSIGN, agent: { ...AGENT, systemPrompt: 1 } },
    { ...ASSIGN, agent: { ...AGENT, model: undefined } },
    { ...ASSIGN, agent: { ...AGENT, allowedTools: "Read" } },
    { ...ASSIGN, agent: { ...AGENT, allowedTools: ["Read", ""] } },
    { ...ASSIGN, agent: { ...AGENT, model: "--dangerous" } },
    { ...ASSIGN, agent: { ...AGENT, model: "a b" } },
    { ...ASSIGN, agent: { ...AGENT, allowedTools: ["Bash(*)"] } },
    { ...ASSIGN, agent: { ...AGENT, allowedTools: ["Write(/**)"] } },
    { ...ASSIGN, agent: { ...AGENT, allowedTools: ["Read,Write"] } },
    { ...ASSIGN, agent: { ...AGENT, allowedTools: ["-Read"] } },
    { ...ASSIGN, agent: { ...AGENT, toolApproval: undefined } },
    { ...ASSIGN, agent: { ...AGENT, toolApproval: "allow_all" } },
    { ...ASSIGN, agent: { ...AGENT, toolApproval: "toString" } },
    { type: "agent.interrupt" },
    { type: "agent.interrupt", agentId: "" },
    { type: "permission.response", requestId: "r" },
    { type: "permission.response", requestId: "r", allow: "true" },
    { type: "permission.response", allow: true },
    { type: "permission.response", requestId: "r", allow: false, message: 42 },
  ])("refuse des champs manquants ou mal typés : %j", (command) => {
    expect(parseAppCommand(JSON.stringify(command)).ok).toBe(false);
  });
});

describe("parseAppCommand : task.assign incomplet (#463)", () => {
  const error = "task.assign : taskId, agent, workingDirectory et prompt requis";

  it.each([{ prompt: "" }, { agent: { id: "a1" } }, { workingDirectory: "" }])(
    "joint la tâche visée au refus : %j",
    (change) => {
      expect(parseAppCommand(JSON.stringify({ ...ASSIGN, ...change }))).toEqual({
        ok: false,
        error,
        taskId: "t",
      });
    },
  );

  it.each([{ taskId: "" }, { taskId: 12 }])("tâche illisible : aucun taskId (%j)", (change) => {
    expect(parseAppCommand(JSON.stringify({ ...ASSIGN, ...change }))).toEqual({ ok: false, error });
  });
});

describe("parseAppCommand : permission.response", () => {
  it("transmet alwaysAllow: true avec un accord (#207)", () => {
    expect(
      parseAppCommand(
        JSON.stringify({
          type: "permission.response",
          requestId: "r",
          allow: true,
          alwaysAllow: true,
        }),
      ),
    ).toEqual({
      ok: true,
      command: { kind: "respond", requestId: "r", allow: true, alwaysAllow: true },
    });
  });

  it.each([
    ["false", { allow: true, alwaysAllow: false }],
    ["une chaîne", { allow: true, alwaysAllow: "true" }],
    ["un nombre", { allow: true, alwaysAllow: 1 }],
    ["null", { allow: true, alwaysAllow: null }],
    ["avec un refus", { allow: false, alwaysAllow: true }],
  ])("refuse alwaysAllow invalide (%s) avec le requestId", (_label, fields) => {
    expect(
      parseAppCommand(JSON.stringify({ type: "permission.response", requestId: "r9", ...fields })),
    ).toMatchObject({ ok: false, requestId: "r9" });
  });

  it("retire un message vide (la raison de refus est alors absente)", () => {
    const empty = parseAppCommand(
      JSON.stringify({ type: "permission.response", requestId: "r", allow: true, message: "" }),
    );
    expect(empty).toEqual({
      ok: true,
      command: { kind: "respond", requestId: "r", allow: true },
    });
  });
});

describe("parseAppCommand : modèle et outils valides", () => {
  it.each([
    "",
    "claude-sonnet-4-5",
    "claude-opus-4-1-20250805",
    "sonnet",
    "anthropic.claude:v1[1m]",
  ])("accepte le modèle %j", (model) => {
    expect(parseAppCommand(JSON.stringify({ ...ASSIGN, agent: { ...AGENT, model } })).ok).toBe(
      true,
    );
  });
  it("accepte des noms d'outils simples", () => {
    const agent = { ...AGENT, allowedTools: ["Read", "Bash", "mcp__srv__tool"] };
    expect(parseAppCommand(JSON.stringify({ ...ASSIGN, agent })).ok).toBe(true);
  });
});

describe("parseAppCommand : app.pair", () => {
  it("accepte la forme canonique du code (6 caractères de l'alphabet Crockford)", () => {
    expect(
      parseAppCommand(JSON.stringify({ type: "app.pair", protocolVersion: 5, code: "K7M4QX" })),
    ).toEqual({ ok: true, command: { kind: "pair", protocolVersion: 5, code: "K7M4QX" } });
  });

  it.each([
    "K7M-4QX", // tiret : l'app normalise, pas le bridge
    "k7m4qx", // minuscules
    "K7M4Q", // trop court
    "K7M4QXX", // trop long
    "K7M4QI", // I hors alphabet
    "K7M4QO", // O hors alphabet
    "K7M4QL", // L hors alphabet
    "K7M4QU", // U hors alphabet
    " K7M4Q",
    "K7M4Q\n",
    "",
  ])("refuse le code %j", (code) => {
    expect(parseAppCommand(JSON.stringify({ type: "app.pair", protocolVersion: 5, code })).ok).toBe(
      false,
    );
  });

  it.each([
    { type: "app.pair", code: "K7M4QX" },
    { type: "app.pair", protocolVersion: "5", code: "K7M4QX" },
    { type: "app.pair", protocolVersion: 5 },
    { type: "app.pair", protocolVersion: 5, code: 123456 },
    { type: "app.pair", protocolVersion: 5, code: ["K7M4QX"] },
  ])("refuse la forme invalide %j", (message) => {
    expect(parseAppCommand(JSON.stringify(message)).ok).toBe(false);
  });
});

describe("parseAppCommand : projects.list", () => {
  it("accepte la commande sans champ", () => {
    expect(parseAppCommand('{"type":"projects.list"}')).toEqual({
      ok: true,
      command: { kind: "listProjects" },
    });
  });

  it("ignore les champs superflus (rien d'une commande n'est relayé)", () => {
    expect(parseAppCommand('{"type":"projects.list","path":"/etc"}')).toEqual({
      ok: true,
      command: { kind: "listProjects" },
    });
  });
});

describe("parseAppCommand : ceo.decide", () => {
  const MEMBER = {
    agentId: "a1",
    name: "Camille",
    role: "Dév front",
    officeId: "o1",
    officeName: "Studio Web",
    project: "web",
    busy: false,
  };
  const DECIDE = {
    type: "ceo.decide",
    requestId: "req-1",
    task: { id: "t1", title: "Corriger le bouton", description: "sur mobile" },
    team: [MEMBER, { ...MEMBER, agentId: "a2", name: "Basile", role: "Dév back" }],
    model: "",
  };
  const parse = (patch: Record<string, unknown>) =>
    parseAppCommand(JSON.stringify({ ...DECIDE, ...patch }));

  it("traduit une demande valide en langage du domaine (champs superflus retirés)", () => {
    const result = parse({
      extra: 1,
      task: { ...DECIDE.task, extra: 2 },
      model: "claude-sonnet-5",
    });
    expect(result).toEqual({
      ok: true,
      command: {
        kind: "decideCeo",
        request: {
          requestId: "req-1",
          task: DECIDE.task,
          team: DECIDE.team,
          model: "claude-sonnet-5",
        },
      },
    });
  });

  it("accepte une équipe vide et une description vide", () => {
    expect(parse({ team: [], task: { ...DECIDE.task, description: "" } }).ok).toBe(true);
  });

  it("requestId illisible : error, avec taskId s'il est lisible", () => {
    for (const requestId of [undefined, "", "a b", "x".repeat(65), 3, "é"]) {
      expect(parse({ requestId })).toEqual({
        ok: false,
        error: expect.stringContaining("requestId"),
        taskId: "t1",
      });
    }
  });

  it("task.id illisible : error sans taskId", () => {
    for (const task of [
      undefined,
      null,
      "t1",
      { ...DECIDE.task, id: "" },
      { ...DECIDE.task, id: 3 },
    ]) {
      const result = parse({ task });
      expect(result).toMatchObject({ ok: false, error: expect.stringContaining("task.id") });
      expect(result).not.toHaveProperty("taskId");
    }
  });

  const invalid = (patch: Record<string, unknown>) => {
    const result = parse(patch);
    expect(result).toMatchObject({
      ok: true,
      command: { kind: "decideCeoInvalid", requestId: "req-1", taskId: "t1" },
    });
    return result;
  };

  it("forme ou bornes invalides : demande refusée (invalid_request), requestId et taskId conservés", () => {
    const text = (n: number) => "x".repeat(n);
    invalid({ task: { ...DECIDE.task, title: "" } });
    invalid({ task: { ...DECIDE.task, title: text(MAX_CEO_BRIEF_TITLE_LENGTH + 1) } });
    invalid({ task: { ...DECIDE.task, description: text(MAX_CEO_BRIEF_DESCRIPTION_LENGTH + 1) } });
    invalid({ task: { ...DECIDE.task, description: 3 } });
    invalid({ team: "a1" });
    invalid({ team: [null] });
    invalid({
      team: Array.from({ length: MAX_CEO_TEAM_SIZE + 1 }, (_, i) => ({
        ...MEMBER,
        agentId: `a${i}`,
      })),
    });
    invalid({ team: [{ ...MEMBER, agentId: "" }] });
    invalid({ team: [{ ...MEMBER, name: "" }] });
    invalid({ team: [{ ...MEMBER, role: "" }] });
    invalid({ team: [{ ...MEMBER, officeId: "" }] });
    invalid({ team: [{ ...MEMBER, name: text(MAX_CEO_BRIEF_FIELD_LENGTH + 1) }] });
    invalid({ team: [{ ...MEMBER, officeName: text(MAX_CEO_BRIEF_FIELD_LENGTH + 1) }] });
    invalid({ team: [{ ...MEMBER, project: 3 }] });
    invalid({ team: [{ ...MEMBER, busy: "non" }] });
  });

  it("accepte des textes à la borne exacte", () => {
    const text = (n: number) => "x".repeat(n);
    expect(
      parse({
        task: { ...DECIDE.task, title: text(MAX_CEO_BRIEF_TITLE_LENGTH) },
        team: [{ ...MEMBER, name: text(MAX_CEO_BRIEF_FIELD_LENGTH) }],
      }).ok,
    ).toBe(true);
  });

  it("agentId en double : refusé", () => {
    invalid({ team: [MEMBER, { ...MEMBER }] });
  });

  it("modèle hors MODEL_ID_PATTERN ou non textuel : refusé ; vide permis", () => {
    for (const model of ["--dangereux", "a b", "-x", 3, undefined]) invalid({ model });
    expect(parse({ model: "" }).ok).toBe(true);
  });
});
