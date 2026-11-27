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
          command: { taskId: "t1", attemptId: "9f1c-A_b", prompt: "fais ceci", spec: SPEC },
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
        command: { taskId: "t", attemptId: "at-1", prompt: "p", spec: SPEC },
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

describe("parseAppCommand : permission.response", () => {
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
