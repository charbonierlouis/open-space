import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import type { SessionCallbacks } from "../../application/ports/agent-session-launcher";
import { ASK_USER_INSTRUCTIONS } from "../../domain/sessions/agent-question";
import { ClaudeAgentSessionLauncher, type QueryFn } from "./claude-agent-session-launcher";
import { createQuestionServer, questionToolHandler } from "./question-server";

describe("questionToolHandler (#326)", () => {
  it("transmet l'entrée brute au cœur et confirme", async () => {
    const seen: unknown[] = [];
    const result = await questionToolHandler((input) => {
      seen.push(input);
      return { accepted: true };
    })({ question: "Quoi ?" });
    expect(seen).toEqual([{ question: "Quoi ?" }]);
    expect(result.isError).toBeFalsy();
  });

  it("un refus revient à l'agent comme erreur d'outil lisible", async () => {
    const result = await questionToolHandler(() => ({ accepted: false, message: "Trop long." }))(
      {},
    );
    expect(result).toEqual({ content: [{ type: "text", text: "Trop long." }], isError: true });
  });

  it("une exception du cœur devient une erreur d'outil, sans trace", async () => {
    const result = await questionToolHandler(() => {
      throw new Error("/home/u/secret");
    })({ question: "x" });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain("secret");
  });

  it("serveur en processus open_space_questions avec le seul outil ask_user", () => {
    const server = createQuestionServer(() => ({ accepted: true }));
    expect(server).toMatchObject({ type: "sdk", name: "open_space_questions" });
    expect(
      Object.keys(
        (server.instance as unknown as { _registeredTools: Record<string, unknown> })
          ._registeredTools,
      ),
    ).toEqual(["ask_user"]);
  });
});

function launch(askUser?: SessionCallbacks["askUser"]): Options {
  let captured: Options | undefined;
  const queryFn: QueryFn = (params) => {
    captured = params.options;
    async function* gen() {
      yield* [] as SDKMessage[];
    }
    return Object.assign(gen(), { close: () => {} }) as unknown as Query;
  };
  new ClaudeAgentSessionLauncher(queryFn).launch(
    {
      spec: {
        agentId: "a1",
        systemPrompt: "Sois bref",
        model: "",
        allowedTools: [],
        toolApproval: "ask_always",
        workingDirectory: "projet",
      },
      prompt: "go",
      stepKind: "work",
      cwd: "/ws/projet",
      tools: [],
      unavailableTools: [],
      browser: false,
    },
    {
      guard: async () => ({ decision: "none" }),
      askPermission: async () => ({ behavior: "allow" }),
      recordVerdict: () => ({ accepted: true }),
      declareDeliverable: () => ({ accepted: true }),
      reportMcpServers: () => {},
      runBrowserTool: async () => ({ ok: true, text: "ok" }),
      ...(askUser ? { askUser } : {}),
    },
    new AbortController().signal,
  );
  return captured!;
}

describe("ClaudeAgentSessionLauncher : question à l'utilisateur (#326)", () => {
  it("charge le serveur et la consigne si le cœur l'offre", () => {
    const options = launch(() => ({ accepted: true }));
    expect(options.mcpServers?.open_space_questions).toMatchObject({ type: "sdk" });
    expect(options.systemPrompt).toMatchObject({
      append: expect.stringContaining(ASK_USER_INSTRUCTIONS),
    });
  });

  it("ne charge rien sinon", () => {
    const options = launch();
    expect(options.mcpServers?.open_space_questions).toBeUndefined();
    expect(options.systemPrompt).toMatchObject({ append: "Sois bref" });
  });
});
