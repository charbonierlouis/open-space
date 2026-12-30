import type { HookInput, Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it, vi } from "vitest";
import type { AgentChatHooks } from "../../application/ports/agent-chat-responder";
import { agentChatRequest } from "../../testing/agent-chat-fixtures";
import type { QueryFn } from "./claude-agent-session-launcher";
import { ClaudeAgentChatResponder } from "./claude-agent-chat-responder";

const session = (message = "Bonjour") => ({ ...agentChatRequest({ message }), cwd: "/p" });
const success = { type: "result", subtype: "success", is_error: false, result: "ok" };
const searchCall = {
  type: "assistant",
  parent_tool_use_id: null,
  message: { content: [{ type: "tool_use", id: "t1", name: "Grep", input: {} }] },
};
const toolResult = (content: string) => ({
  type: "user",
  parent_tool_use_id: null,
  message: { content: [{ type: "tool_result", tool_use_id: "t1", content }] },
});

function fakeQuery(messages: unknown[] = [success]) {
  const calls: Array<{ prompt: string; options: Options }> = [];
  const queryFn: QueryFn = (params) => {
    calls.push(params as { prompt: string; options: Options });
    async function* gen() {
      for (const m of messages) yield m as SDKMessage;
    }
    return Object.assign(gen(), { close: () => undefined }) as unknown as Query;
  };
  return { queryFn, calls };
}

const hooks = (): AgentChatHooks => ({
  onText: vi.fn(),
  decide: vi.fn((tool: string) =>
    tool === "Read"
      ? { allowed: true as const, input: { file_path: "/p/réel" } }
      : { allowed: false as const, reason: "non" },
  ),
  visibleFiles: vi.fn((files: readonly string[]) => files.filter((f) => f !== ".env")),
});

async function options(h = hooks(), message?: string) {
  const { queryFn, calls } = fakeQuery();
  await new ClaudeAgentChatResponder(queryFn).respond(
    session(message),
    h,
    new AbortController().signal,
  );
  return calls[0]!;
}

async function runHook(opts: Options, event: "PreToolUse" | "PostToolUse", input: object) {
  const hook = opts.hooks![event]![0]!.hooks[0]!;
  return hook({ hook_event_name: event, ...input } as unknown as HookInput, "t1", {
    signal: new AbortController().signal,
  });
}

describe("ClaudeAgentChatResponder", () => {
  it("ouvre une session fermée : trois outils de lecture, aucun réglage, mémoire ni connecteur", async () => {
    const { options: opts } = await options();
    expect(opts).toMatchObject({
      cwd: "/p",
      tools: ["Read", "Glob", "Grep"],
      settingSources: [],
      strictMcpConfig: true,
      agents: {},
      persistSession: false,
      permissionMode: "default",
    });
    expect(opts.allowedTools).toBeUndefined();
    expect(opts.mcpServers).toBeUndefined();
    expect(opts.plugins).toBeUndefined();
    expect(opts.maxTurns).toBeLessThanOrEqual(20);
    expect(opts.env?.CLAUDE_CODE_DISABLE_AUTO_MEMORY).toBe("1");
    await expect(opts.canUseTool!("Read", {}, {} as never)).resolves.toMatchObject({
      behavior: "deny",
    });
  });

  it("n'envoie aucun « @ » brut : une mention joindrait le fichier sans passer par la garde", async () => {
    const { prompt, options: opts } = await options(hooks(), "voir @.env et @/etc/secret");
    expect(prompt).not.toContain("@");
    const data = JSON.parse(prompt.slice(prompt.indexOf("\n") + 1)) as { message: string };
    expect(data.message).toBe("voir @.env et @/etc/secret");
    expect(opts.systemPrompt).toContain("Sois précise.");
    expect(opts.systemPrompt).not.toContain("voir @.env");
  });

  it("soumet chaque appel à la garde et applique l'entrée qu'elle impose", async () => {
    const { options: opts } = await options();
    await expect(
      runHook(opts, "PreToolUse", { tool_name: "Read", tool_input: {} }),
    ).resolves.toMatchObject({
      hookSpecificOutput: {
        permissionDecision: "allow",
        updatedInput: { file_path: "/p/réel" },
      },
    });
    await expect(
      runHook(opts, "PreToolUse", { tool_name: "Bash", tool_input: {} }),
    ).resolves.toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
  });

  it("refuse si la garde échoue, et vide le résultat si le filtre échoue", async () => {
    const broken = hooks();
    broken.decide = () => {
      throw new Error("disque");
    };
    broken.visibleFiles = () => {
      throw new Error("disque");
    };
    const { options: opts } = await options(broken);
    await expect(
      runHook(opts, "PreToolUse", { tool_name: "Read", tool_input: {} }),
    ).resolves.toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
    await expect(
      runHook(opts, "PostToolUse", { tool_name: "Grep", tool_response: { filenames: [".env"] } }),
    ).resolves.toMatchObject({
      hookSpecificOutput: { updatedToolOutput: { filenames: [], numFiles: 0 } },
    });
  });

  it("reconstruit les résultats de Grep et Glob à partir des seuls fichiers visibles", async () => {
    const { options: opts } = await options();
    const response = { filenames: [".env", "a.ts"], numFiles: 2, content: "secret" };
    await expect(
      runHook(opts, "PostToolUse", { tool_name: "Grep", tool_response: response }),
    ).resolves.toEqual({
      hookSpecificOutput: {
        hookEventName: "PostToolUse",
        updatedToolOutput: { mode: "files_with_matches", filenames: ["a.ts"], numFiles: 1 },
      },
    });
    await expect(
      runHook(opts, "PostToolUse", { tool_name: "Glob", tool_response: response }),
    ).resolves.toMatchObject({
      hookSpecificOutput: {
        updatedToolOutput: { filenames: ["a.ts"], numFiles: 1, truncated: false },
      },
    });
    await expect(runHook(opts, "PostToolUse", { tool_name: "Read" })).resolves.toEqual({});
  });

  it("abandonne la réponse si un nom sensible atteint quand même le modèle", async () => {
    const { queryFn } = fakeQuery([searchCall, toolResult("Found 1 file\nsrc/.env"), success]);
    await expect(
      new ClaudeAgentChatResponder(queryFn).respond(
        session(),
        hooks(),
        new AbortController().signal,
      ),
    ).rejects.toThrow("sensible");
  });

  it("relaie le texte et rend l'usage", async () => {
    const h = hooks();
    const { queryFn } = fakeQuery([
      {
        type: "assistant",
        parent_tool_use_id: null,
        message: { content: [{ type: "text", text: "Voilà" }] },
      },
      toolResult("src/a.ts"),
      {
        ...success,
        usage: { input_tokens: 1, output_tokens: 2 },
        total_cost_usd: 0,
        duration_ms: 1,
        num_turns: 1,
      },
    ]);
    const outcome = await new ClaudeAgentChatResponder(queryFn).respond(
      session(),
      h,
      new AbortController().signal,
    );
    expect(h.onText).toHaveBeenCalledWith("Voilà");
    expect(outcome.usage).toMatchObject({ outputTokens: 2 });
  });
});
