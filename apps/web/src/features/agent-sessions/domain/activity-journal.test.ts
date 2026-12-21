import { describe, expect, it } from "vitest";
import {
  JOURNAL_MAX_ENTRIES,
  JOURNAL_MAX_TEXT,
  applyToJournals,
  describeTool,
  journalStartedAt,
  type JournalBoard,
} from "./activity-journal";
import type { SessionEvent } from "./session-events";

const tool = (input: unknown, name = "Read", taskId = "t1"): SessionEvent => ({
  type: "tool",
  agentId: "a1",
  taskId,
  toolUseId: "u1",
  tool: name,
  input,
});
const status = (taskId?: string): SessionEvent => ({
  type: "status",
  agentId: "a1",
  activity: "thinking",
  ...(taskId ? { taskId } : {}),
});
const run = (events: SessionEvent[], from: JournalBoard = {}): JournalBoard =>
  events.reduce((board, event, i) => applyToJournals(board, event, 1000 + i), from);
const entries = (board: JournalBoard) => board["a1"]?.entries ?? [];

describe("describeTool", () => {
  it.each([
    ["Read", { file_path: "src/a.ts" }, "read", "src/a.ts"],
    ["Grep", { pattern: "bouton" }, "search", "bouton"],
    ["Glob", { pattern: "**/*.ts" }, "search", "**/*.ts"],
    ["Edit", { file_path: "src/b.ts" }, "edit", "src/b.ts"],
    ["Write", { file_path: "src/c.ts" }, "edit", "src/c.ts"],
    ["Bash", { command: "pnpm test" }, "command", "pnpm test"],
    ["WebFetch", { url: "https://exemple.fr/page?x=1" }, "web", "exemple.fr"],
    ["Truc", { a: 1 }, "other", undefined],
  ])("%s -> %s", (name, input, kind, text) => {
    expect(describeTool(name, input)).toEqual({ kind, ...(text ? { text } : {}) });
  });

  it("ignore une entrée inattendue", () => {
    expect(describeTool("Read", null)).toEqual({ kind: "read" });
    expect(describeTool("Bash", { command: 3 })).toEqual({ kind: "command" });
  });
});

describe("applyToJournals", () => {
  it("note le début de la tâche", () => {
    const board = run([status("t1")]);
    expect(entries(board)).toMatchObject([{ kind: "started", at: 1000 }]);
    expect(board["a1"]?.taskId).toBe("t1");
  });

  it("n'ajoute rien pour un statut répété ou sans tâche", () => {
    const board = run([status("t1"), status("t1"), status()]);
    expect(entries(board)).toHaveLength(1);
  });

  it("ajoute outil, message, demande et issue", () => {
    const board = run([
      status("t1"),
      tool({ command: "pnpm test" }, "Bash"),
      { type: "message", agentId: "a1", taskId: "t1", text: "Bonjour" },
      {
        type: "permission_requested",
        request: {
          requestId: "r1",
          agentId: "a1",
          taskId: "t1",
          toolUseId: "u2",
          tool: "Bash",
          title: "x",
          input: { command: "rm x" },
          truncated: false,
          expiresAt: 5000,
        },
      },
      {
        type: "permission_resolved",
        requestId: "r1",
        agentId: "a1",
        taskId: "t1",
        outcome: "allowed",
      },
    ]);
    expect(entries(board).map((e) => e.kind)).toEqual([
      "started",
      "command",
      "message",
      "permission",
    ]);
    expect(entries(board)[1]).toMatchObject({ text: "pnpm test" });
    expect(entries(board)[2]).toMatchObject({ text: "Bonjour" });
    expect(entries(board)[3]).toMatchObject({
      permission: { tool: "command", outcome: "allowed" },
      text: "rm x",
    });
  });

  it.each([
    ["denied", "denied"],
    ["timeout", "expired"],
    ["cancelled", "expired"],
  ] as const)("issue %s -> %s", (outcome, expected) => {
    const request: SessionEvent = {
      type: "permission_requested",
      request: {
        requestId: "r1",
        agentId: "a1",
        taskId: "t1",
        toolUseId: "u",
        tool: "Edit",
        title: "x",
        input: {},
        truncated: false,
        expiresAt: 1,
      },
    };
    const board = run([
      request,
      { type: "permission_resolved", requestId: "r1", agentId: "a1", taskId: "t1", outcome },
    ]);
    expect(entries(board)[0]?.permission).toEqual({ tool: "edit", outcome: expected });
  });

  it("note la fin de la tâche", () => {
    const board = run([
      status("t1"),
      { type: "task_finished", agentId: "a1", taskId: "t1", outcome: "failed" },
    ]);
    expect(entries(board)[1]).toMatchObject({ kind: "finished", outcome: "failed" });
  });

  it("borne le journal à 100 entrées en gardant les plus récentes", () => {
    const events = Array.from({ length: JOURNAL_MAX_ENTRIES + 20 }, (_, i) =>
      tool({ file_path: `f${i}` }),
    );
    const list = entries(run(events));
    expect(list).toHaveLength(JOURNAL_MAX_ENTRIES);
    expect(list.at(-1)?.text).toBe(`f${JOURNAL_MAX_ENTRIES + 19}`);
  });

  it("borne les textes", () => {
    const board = run([
      { type: "message", agentId: "a1", taskId: "t1", text: "y".repeat(JOURNAL_MAX_TEXT * 3) },
    ]);
    expect(entries(board)[0]?.text).toHaveLength(JOURNAL_MAX_TEXT);
  });

  it("repart de zéro à une nouvelle tâche", () => {
    const board = run([status("t1"), tool({ file_path: "a" }), status("t2")]);
    expect(board["a1"]?.taskId).toBe("t2");
    expect(entries(board).map((e) => e.kind)).toEqual(["started"]);
  });

  it("une tâche relancée après sa fin ouvre un nouveau journal", () => {
    const board = applyToJournals(
      run([
        status("t1"),
        tool({ file_path: "a" }),
        { type: "task_finished", agentId: "a1", taskId: "t1", outcome: "failed" },
      ]),
      status("t1"),
      5000,
    );
    expect(entries(board)).toMatchObject([{ kind: "started", at: 5000 }]);
    expect(board["a1"]?.startedAt).toBe(5000);
  });

  it("un outil d'une tâche relancée ouvre aussi un nouveau journal, un statut libre non", () => {
    const finished = run([
      status("t1"),
      { type: "task_finished", agentId: "a1", taskId: "t1", outcome: "completed" },
    ]);
    const idle: SessionEvent = { type: "status", agentId: "a1", activity: "idle", taskId: "t1" };
    expect(applyToJournals(finished, idle, 9)).toBe(finished);
    const again = applyToJournals(finished, tool({ file_path: "b" }), 7000);
    expect(entries(again).map((e) => e.kind)).toEqual(["started", "read"]);
    expect(again["a1"]?.startedAt).toBe(7000);
  });

  it("garde le démarrage sur le journal, même après la borne des entrées", () => {
    const events = [
      status("t1"),
      ...Array.from({ length: JOURNAL_MAX_ENTRIES + 5 }, (_, i) => tool({ file_path: `f${i}` })),
    ];
    const board = run(events);
    expect(entries(board).some((e) => e.kind === "started")).toBe(false);
    expect(board["a1"]?.startedAt).toBe(1000);
    expect(journalStartedAt(board["a1"], "t1")).toBe(1000);
    expect(journalStartedAt(board["a1"], "t2")).toBeUndefined();
    expect(journalStartedAt(undefined, "t1")).toBeUndefined();
  });

  it("garde le journal à la déconnexion et au snapshot", () => {
    const before = run([status("t1"), tool({ file_path: "a" })]);
    expect(applyToJournals(before, { type: "unlinked" }, 9)).toBe(before);
    expect(
      applyToJournals(before, { type: "snapshot", snapshot: { capacity: 1, running: [] } }, 9),
    ).toBe(before);
  });

  it("ne mélange pas les agents et ne modifie pas l'entrée", () => {
    const before = run([status("t1")]);
    const frozen = JSON.stringify(before);
    const after = applyToJournals(
      before,
      { type: "message", agentId: "a2", taskId: "t9", text: "salut" },
      5,
    );
    expect(JSON.stringify(before)).toBe(frozen);
    expect(after["a1"]).toBe(before["a1"]);
    expect(after["a2"]?.entries).toHaveLength(1);
  });
});

describe("appel d'outil accordé automatiquement (#298)", () => {
  const mcp = (name: string): SessionEvent => tool({ q: "x" }, name);
  const onlySlack = (toolName: string) => toolName.startsWith("mcp__slack__");

  it("marque l'entrée quand la règle dit que le connecteur de l'outil est autorisé automatiquement", () => {
    const board = applyToJournals({}, mcp("mcp__slack__post"), 5, onlySlack);
    expect(board["a1"]?.entries[0]).toMatchObject({ kind: "other", autoAllowed: true });
  });

  it("ne marque ni un autre outil, ni un appel sans règle", () => {
    const other = applyToJournals({}, mcp("mcp__notion__read"), 5, onlySlack);
    expect(other["a1"]?.entries[0]).not.toHaveProperty("autoAllowed");
    const noRule = applyToJournals({}, mcp("mcp__slack__post"), 5);
    expect(noRule["a1"]?.entries[0]).not.toHaveProperty("autoAllowed");
  });
});
