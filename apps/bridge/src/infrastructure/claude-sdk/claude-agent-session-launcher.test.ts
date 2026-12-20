import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { StepKind } from "@open-space/shared/domain";
import { getEventListeners } from "node:events";
import { describe, expect, it } from "vitest";
import type {
  PermissionAsk,
  SessionCallbacks,
} from "../../application/ports/agent-session-launcher";
import type { SessionMessage } from "../../domain/sessions/session-message";
import type { SessionSpec } from "../../domain/sessions/session-spec";
import { ClaudeAgentSessionLauncher, type QueryFn } from "./claude-agent-session-launcher";
import { verdictToolHandler } from "./verdict-server";
import { VERDICT_TOOL_NAME } from "../../domain/sessions/step-verdict";

/** Outil de déclaration d'un livrable (#124), toujours auto-approuvé. */
const DECLARE = "mcp__open_space_deliverables__declare_deliverable";

const spec = (over: Partial<SessionSpec> = {}): SessionSpec => ({
  agentId: "a1",
  systemPrompt: "Sois bref",
  model: "",
  allowedTools: ["Read"],
  toolApproval: "ask_always",
  workingDirectory: "projet",
  ...over,
});

/** Faux `query()` : rejoue des messages, puis se termine (ou échoue). */
function fakeQuery(messages: unknown[], failure?: unknown, closeFails = false) {
  const calls: Array<{ prompt: string; options?: Options }> = [];
  let closes = 0;
  const queryFn: QueryFn = (params) => {
    calls.push(params);
    async function* gen() {
      for (const m of messages) yield m as SDKMessage;
      if (failure !== undefined) throw failure;
    }
    return Object.assign(gen(), {
      close: () => {
        closes += 1;
        if (closeFails) throw new Error("déjà fermé");
      },
    }) as unknown as Query;
  };
  return { queryFn, calls, closes: () => closes };
}

const callbacks = (over: Partial<SessionCallbacks> = {}): SessionCallbacks => ({
  guard: async () => ({ decision: "none" }),
  askPermission: async () => ({ behavior: "allow" }),
  recordVerdict: () => ({ accepted: true }),
  declareDeliverable: () => ({ accepted: true }),
  reportMcpServers: () => {},
  runBrowserTool: async () => ({ ok: false, message: "" }),
  ...over,
});

const collect = async (stream: AsyncIterable<SessionMessage>) => {
  const out: SessionMessage[] = [];
  for await (const m of stream) out.push(m);
  return out;
};

const launch = (
  q: ReturnType<typeof fakeQuery>,
  s: SessionSpec = spec(),
  cb: SessionCallbacks = callbacks(),
  signal: AbortSignal = new AbortController().signal,
  stepKind: StepKind = "work",
) => {
  const stream = new ClaudeAgentSessionLauncher(q.queryFn).launch(
    {
      spec: s,
      prompt: "go",
      stepKind,
      cwd: "/ws/projet",
      tools: [],
      unavailableTools: [],
      browser: false,
    },
    cb,
    signal,
  );
  return { stream, options: q.calls[0]!.options! };
};

describe("ClaudeAgentSessionLauncher — options du SDK", () => {
  it("transmet le binaire Claude configuré (#81), sinon laisse le SDK le trouver", () => {
    expect(launch(fakeQuery([])).options).not.toHaveProperty("pathToClaudeCodeExecutable");
    const q = fakeQuery([]);
    new ClaudeAgentSessionLauncher(q.queryFn, { claudeExecutable: "/app/claude" }).launch(
      {
        spec: spec(),
        prompt: "go",
        stepKind: "work",
        cwd: "/ws/projet",
        tools: [],
        unavailableTools: [],
        browser: false,
      },
      callbacks(),
      new AbortController().signal,
    );
    expect(q.calls[0]!.options!.pathToClaudeCodeExecutable).toBe("/app/claude");
  });

  it("appelle query tout de suite avec le prompt et des options sûres", () => {
    const q = fakeQuery([]);
    const { options } = launch(q);
    expect(q.calls[0]!.prompt).toBe("go");
    expect(options.cwd).toBe("/ws/projet");
    expect(options.permissionMode).toBe("default");
    expect(options.settingSources).toEqual(["user"]);
    expect(options.allowedTools).toEqual(["Read", DECLARE]);
    expect(options.hooks?.PreToolUse).toHaveLength(1);
    expect(typeof options.canUseTool).toBe("function");
    expect(options.abortController).toBeInstanceOf(AbortController);
    expect(options).not.toHaveProperty("allowDangerouslySkipPermissions");
  });

  it("prompt système : preset claude_code, prompt de l'agent ajouté seulement s'il n'est pas blanc", () => {
    expect(launch(fakeQuery([])).options.systemPrompt).toEqual({
      type: "preset",
      preset: "claude_code",
      append: "Sois bref",
    });
    expect(launch(fakeQuery([]), spec({ systemPrompt: "  " })).options.systemPrompt).toEqual({
      type: "preset",
      preset: "claude_code",
    });
  });

  it("modèle : omis s'il est vide, transmis rogné sinon", () => {
    expect(launch(fakeQuery([])).options).not.toHaveProperty("model");
    expect(launch(fakeQuery([]), spec({ model: " claude-x " })).options.model).toBe("claude-x");
  });

  it("choix de modèle (#125) : chaîne vide = modèle par défaut (option absente), alias transmis tel quel", () => {
    expect(launch(fakeQuery([]), spec({ model: "" })).options).not.toHaveProperty("model");
    for (const alias of ["haiku", "sonnet", "opus"]) {
      expect(launch(fakeQuery([]), spec({ model: alias })).options.model).toBe(alias);
    }
  });

  it("allowedTools = outils auto-approuvés (lecture seule en auto_read_only)", () => {
    const { options } = launch(
      fakeQuery([]),
      spec({ allowedTools: ["Edit"], toolApproval: "auto_read_only" }),
    );
    expect(options.allowedTools).toEqual(["Edit", "Read", "Glob", "Grep", "LS", DECLARE]);
  });

  it("l'abort du signal interrompt la requête du SDK (y compris un signal déjà annulé)", () => {
    const controller = new AbortController();
    const { options } = launch(fakeQuery([]), spec(), callbacks(), controller.signal);
    expect(options.abortController!.signal.aborted).toBe(false);
    controller.abort();
    expect(options.abortController!.signal.aborted).toBe(true);

    const already = launch(fakeQuery([]), spec(), callbacks(), AbortSignal.abort());
    expect(already.options.abortController!.signal.aborted).toBe(true);
  });
});

describe("ClaudeAgentSessionLauncher — décisions du cœur", () => {
  it("le hook PreToolUse interroge la garde", async () => {
    const seen: unknown[] = [];
    const { options } = launch(
      fakeQuery([]),
      spec(),
      callbacks({
        guard: async (call) => {
          seen.push(call);
          return { decision: "ask" };
        },
      }),
    );
    const hook = options.hooks!.PreToolUse![0]!.hooks[0]!;
    const out = await hook(
      { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "ls" } } as never,
      "u1",
      { signal: new AbortController().signal },
    );
    expect(seen).toEqual([{ tool: "Bash", input: { command: "ls" } }]);
    expect(out).toMatchObject({ hookSpecificOutput: { permissionDecision: "ask" } });
  });

  it("canUseTool relaie la demande ; l'accord renvoie l'entrée ORIGINALE", async () => {
    const asked: Array<{ ask: PermissionAsk; signal: AbortSignal }> = [];
    const { options } = launch(
      fakeQuery([]),
      spec(),
      callbacks({
        askPermission: async (ask, signal) => {
          asked.push({ ask, signal });
          return { behavior: "allow" };
        },
      }),
    );
    const input = { command: "ls" };
    const signal = new AbortController().signal;
    const verdict = await options.canUseTool!("Bash", input, {
      signal,
      toolUseID: "u1",
      decisionReason: "raison",
    } as never);
    expect(verdict).toEqual({ behavior: "allow", updatedInput: input });
    expect((verdict as { updatedInput: unknown }).updatedInput).toBe(input);
    expect(asked).toEqual([
      { ask: { tool: "Bash", input, toolUseId: "u1", decisionReason: "raison" }, signal },
    ]);
  });

  it("canUseTool : refus avec message ; raison non textuelle ignorée", async () => {
    const asked: PermissionAsk[] = [];
    const { options } = launch(
      fakeQuery([]),
      spec(),
      callbacks({
        askPermission: async (ask) => {
          asked.push(ask);
          return { behavior: "deny", message: "non" };
        },
      }),
    );
    const verdict = await options.canUseTool!("Bash", {}, {
      signal: new AbortController().signal,
      toolUseID: "u1",
      decisionReason: 42,
    } as never);
    expect(verdict).toEqual({ behavior: "deny", message: "non" });
    expect(asked[0]).not.toHaveProperty("decisionReason");
  });
});

describe("ClaudeAgentSessionLauncher — flux de messages", () => {
  it("traduit les messages du SDK et ferme la requête à la fin du flux", async () => {
    const q = fakeQuery([
      { type: "system", subtype: "init" },
      { type: "assistant", message: { content: [{ type: "text", text: "salut" }] } },
    ]);
    const { stream } = launch(q);
    expect(await collect(stream)).toEqual([{ kind: "text", text: "salut" }]);
    expect(q.closes()).toBe(1);
  });

  it("ferme la requête quand le consommateur quitte le flux plus tôt", async () => {
    const q = fakeQuery([
      { type: "assistant", message: { content: [{ type: "text", text: "1" }] } },
      { type: "assistant", message: { content: [{ type: "text", text: "2" }] } },
    ]);
    const { stream } = launch(q);
    const iterator = stream[Symbol.asyncIterator]();
    await iterator.next();
    await iterator.return?.();
    expect(q.closes()).toBe(1);
  });

  it("une erreur du SDK devient un échec d'exécution, sans consommation", async () => {
    const q = fakeQuery([], new Error("réseau coupé"));
    expect(await collect(launch(q).stream)).toEqual([
      { kind: "failed", reason: "execution_error", message: "réseau coupé" },
    ]);
    expect(q.closes()).toBe(1);
  });

  it("une erreur à la fermeture est ignorée", async () => {
    const q = fakeQuery(
      [{ type: "assistant", message: { content: [{ type: "text", text: "a" }] } }],
      undefined,
      true,
    );
    expect(await collect(launch(q).stream)).toHaveLength(1);
  });
});

describe("ClaudeAgentSessionLauncher — échec synchrone de query()", () => {
  it("retire l'écouteur d'abandon du signal si query() lève tout de suite", () => {
    const controller = new AbortController();
    const queryFn: QueryFn = () => {
      throw new Error("query() a échoué");
    };
    expect(() =>
      new ClaudeAgentSessionLauncher(queryFn).launch(
        {
          spec: spec(),
          prompt: "go",
          stepKind: "work",
          cwd: "/ws/projet",
          tools: [],
          unavailableTools: [],
          browser: false,
        },
        callbacks(),
        controller.signal,
      ),
    ).toThrow("query() a échoué");
    expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
  });
});

describe("ClaudeAgentSessionLauncher — outil de verdict", () => {
  const check = (s: SessionSpec = spec(), cb: SessionCallbacks = callbacks()) =>
    launch(fakeQuery([]), s, cb, new AbortController().signal, "check").options;

  it("étape de travail : ni serveur MCP, ni outil de verdict, ni consigne", () => {
    const { options } = launch(fakeQuery([]));
    // Seul le serveur des livrables (#124) est chargé : ni verdict ni navigateur.
    expect(Object.keys(options.mcpServers ?? {})).toEqual(["open_space_deliverables"]);
    expect(options.allowedTools).not.toContain(VERDICT_TOOL_NAME);
    expect(JSON.stringify(options.systemPrompt)).not.toContain("submit_verdict");
  });

  it("étape de contrôle : serveur MCP en processus open_space", () => {
    const options = check();
    expect(Object.keys(options.mcpServers ?? {})).toEqual([
      "open_space",
      "open_space_deliverables",
    ]);
    expect(options.mcpServers?.open_space).toMatchObject({ type: "sdk", name: "open_space" });
  });

  it("étape de contrôle : outil auto-approuvé en plus des outils de l'agent, sans rien élargir d'autre", () => {
    const options = check(spec({ allowedTools: ["Read"] }));
    expect(options.allowedTools).toEqual(["Read", DECLARE, VERDICT_TOOL_NAME]);
    expect(options.permissionMode).toBe("default");
    expect(options.settingSources).toEqual(["user"]);
  });

  it("étape de contrôle : la consigne est ajoutée au prompt système, après celui de l'agent", () => {
    const { systemPrompt } = check();
    expect(systemPrompt).toMatchObject({ type: "preset", preset: "claude_code" });
    const append = (systemPrompt as { append: string }).append;
    expect(append.startsWith("Sois bref")).toBe(true);
    expect(append).toContain("submit_verdict");
    expect(append).toMatch(/rappel|nouveau/i);
    // Prompt de l'agent blanc : la consigne reste présente.
    const blank = check(spec({ systemPrompt: " " })).systemPrompt as { append: string };
    expect(blank.append).toContain("submit_verdict");
  });

  it("le hook PreToolUse laisse passer l'outil de verdict (jamais ask ni deny) via la garde du cœur", async () => {
    const options = check(
      spec(),
      callbacks({
        guard: async (c) =>
          c.tool === VERDICT_TOOL_NAME ? { decision: "none" } : { decision: "ask" },
      }),
    );
    const hook = options.hooks!.PreToolUse![0]!.hooks[0]!;
    const run = (tool_name: string) =>
      hook({ hook_event_name: "PreToolUse", tool_name, tool_input: {} } as never, undefined, {
        signal: new AbortController().signal,
      });
    expect(await run(VERDICT_TOOL_NAME)).toEqual({});
    expect(await run("Bash")).toMatchObject({
      hookSpecificOutput: { permissionDecision: "ask" },
    });
  });
});

describe("verdictToolHandler", () => {
  it("verdict accepté : confirmation, pas d'erreur", async () => {
    const seen: unknown[] = [];
    const handler = verdictToolHandler((input) => {
      seen.push(input);
      return { accepted: true };
    });
    const result = await handler({ verdict: "ko", comment: "Corrige" });
    expect(seen).toEqual([{ verdict: "ko", comment: "Corrige" }]);
    expect(result.isError).toBeFalsy();
    expect(result.content[0]).toMatchObject({
      type: "text",
      text: expect.stringContaining("enregistré"),
    });
  });

  it("verdict refusé : isError avec le message du cœur", async () => {
    const handler = verdictToolHandler(() => ({ accepted: false, message: "Commentaire vide." }));
    const result = await handler({ verdict: "ok", comment: "" });
    expect(result.isError).toBe(true);
    expect(result.content[0]).toMatchObject({ type: "text", text: "Commentaire vide." });
  });
});
