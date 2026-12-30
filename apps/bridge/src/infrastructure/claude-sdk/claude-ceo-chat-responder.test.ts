import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { existsSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  CeoChatUsageLimitError,
  type CeoChatHooks,
} from "../../application/ports/ceo-chat-responder";
import { chatRequest, recruitmentContext } from "../../testing/ceo-chat-fixtures";
import type { QueryFn, SessionPrompt } from "./claude-agent-session-launcher";
import type * as CeoChatServerModule from "./ceo-chat-server";
import { ClaudeCeoChatResponder } from "./claude-ceo-chat-responder";
import { CEO_CHAT_ALLOWED_TOOLS } from "./ceo-chat-session-options";

/** Hooks réellement transmis au serveur d'outils : permet de simuler un appel de `propose_task`. */
const seen = vi.hoisted(() => ({ hooks: undefined as CeoChatHooks | undefined }));
vi.mock("./ceo-chat-server", async (importOriginal) => {
  const original = await importOriginal<typeof CeoChatServerModule>();
  return {
    ...original,
    createCeoChatServer: (...args: Parameters<typeof original.createCeoChatServer>) => {
      seen.hooks = args[1];
      return original.createCeoChatServer(...args);
    },
  };
});
/** Message factice : le modèle appelle `propose_task` à ce moment du flux. */
const proposeCall =
  (raw: unknown = {}) =>
  () =>
    seen.hooks!.proposeTask(raw);

const success = (extra: Record<string, unknown> = {}) => ({
  type: "result",
  subtype: "success",
  is_error: false,
  result: "ok",
  usage: { input_tokens: 10, output_tokens: 20 },
  total_cost_usd: 0.02,
  duration_ms: 1200,
  num_turns: 2,
  ...extra,
});
const delta = (text: string) => ({
  type: "stream_event",
  parent_tool_use_id: null,
  event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
});
const turnStart = {
  type: "stream_event",
  parent_tool_use_id: null,
  event: { type: "message_start" },
};
const assistant = (content: unknown[], extra: Record<string, unknown> = {}) => ({
  type: "assistant",
  parent_tool_use_id: null,
  message: { content },
  ...extra,
});

function fakeQuery(messages: unknown[], failure?: unknown) {
  const calls: Array<{ prompt: SessionPrompt; options?: Options; cwdExisted: boolean }> = [];
  let closes = 0;
  const queryFn: QueryFn = (params) => {
    calls.push({
      ...params,
      cwdExisted: params.options?.cwd ? existsSync(params.options.cwd) : false,
    });
    async function* gen() {
      for (const m of messages) {
        if (typeof m === "function") m();
        else yield m as SDKMessage;
      }
      if (failure !== undefined) throw failure;
    }
    return Object.assign(gen(), {
      close: () => {
        closes += 1;
      },
    }) as unknown as Query;
  };
  return { queryFn, calls, closes: () => closes };
}

function recorder() {
  const texts: string[] = [];
  const proposals: unknown[] = [];
  const hooks: CeoChatHooks = {
    onText: (text) => texts.push(text),
    proposeTask: (raw) => (proposals.push(raw), { accepted: true }),
    proposeRoutine: () => ({ accepted: true }),
    proposeRecruitment: () => ({ accepted: true }),
  };
  return { hooks, texts, proposals };
}

const respond = (
  q: ReturnType<typeof fakeQuery>,
  hooks: CeoChatHooks,
  signal = new AbortController().signal,
  request = chatRequest(),
) => new ClaudeCeoChatResponder(q.queryFn).respond(request, hooks, signal);

describe("ClaudeCeoChatResponder", () => {
  it("lance une session sans outil du SDK, dans un dossier temporaire supprimé ensuite", async () => {
    const q = fakeQuery([success()]);
    await respond(q, recorder().hooks, undefined, chatRequest({ model: "claude-sonnet-5" }));
    const { options, prompt, cwdExisted } = q.calls[0]!;
    expect(options?.tools).toEqual([]);
    expect(options?.settingSources).toEqual([]);
    expect(options?.allowedTools).toEqual([...CEO_CHAT_ALLOWED_TOOLS]);
    expect(options?.model).toBe("claude-sonnet-5");
    expect(prompt).toContain("Où en est-on ?");
    expect(cwdExisted).toBe(true);
    expect(existsSync(options!.cwd!)).toBe(false);
    expect(q.closes()).toBe(1);
  });

  it.each([
    ["site v31 avec des profils", 31, recruitmentContext(), true],
    ["site v30", 30, recruitmentContext(), false],
    ["aucun profil recrutable", 31, recruitmentContext({ recruitableProfiles: [] }), false],
    ["contexte sans profils", 31, recruitmentContext({ recruitableProfiles: undefined }), false],
  ])("propose_recruitment (#301) : %s", async (_label, protocolVersion, context, offered) => {
    const q = fakeQuery([success()]);
    await respond(q, recorder().hooks, undefined, chatRequest({ protocolVersion, context }));
    const prompt = String(q.calls[0]!.options?.systemPrompt);
    expect(prompt.includes("propose_recruitment")).toBe(offered);
  });

  it("transmet le binaire Claude choisi (#81)", async () => {
    const q = fakeQuery([success()]);
    await new ClaudeCeoChatResponder(q.queryFn, { claudeExecutable: "/opt/claude" }).respond(
      chatRequest(),
      recorder().hooks,
      new AbortController().signal,
    );
    expect(q.calls[0]!.options?.pathToClaudeCodeExecutable).toBe("/opt/claude");
  });

  it("relaie les morceaux de texte au fil de l'eau et rend l'usage", async () => {
    const { hooks, texts } = recorder();
    const q = fakeQuery([
      turnStart,
      delta("Bon"),
      delta("jour"),
      assistant([{ type: "text", text: "Bonjour" }]),
      success(),
    ]);
    const outcome = await respond(q, hooks);
    expect(texts).toEqual(["Bon", "jour"]);
    expect(outcome.usage).toEqual({
      inputTokens: 10,
      outputTokens: 20,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      costUsd: 0.02,
      durationMs: 1200,
      numTurns: 2,
    });
  });

  it("sans flux partiel, relaie le texte du message complet ; ignore la réflexion et les appels d'outil", async () => {
    const { hooks, texts } = recorder();
    const q = fakeQuery([
      assistant([
        { type: "thinking", thinking: "secret" },
        { type: "text", text: "Voici." },
        { type: "tool_use", id: "u1", name: "mcp__x__list_team", input: {} },
      ]),
      success(),
    ]);
    await respond(q, hooks);
    expect(texts).toEqual(["Voici."]);
  });

  it("sépare par un paragraphe le texte d'un tour suivant (après un appel d'outil)", async () => {
    const { hooks, texts } = recorder();
    const q = fakeQuery([
      turnStart,
      delta("Je regarde."),
      assistant([{ type: "text", text: "Je regarde." }]),
      turnStart,
      delta("Voilà"),
      delta(" tout."),
      assistant([{ type: "text", text: "Voilà tout." }]),
      success(),
    ]);
    await respond(q, hooks);
    expect(texts.join("")).toBe("Je regarde.\n\nVoilà tout.");
  });

  it("ignore les messages d'un sous-agent", async () => {
    const { hooks, texts } = recorder();
    const q = fakeQuery([
      { ...delta("intrus"), parent_tool_use_id: "toolu_1" },
      assistant([{ type: "text", text: "intrus" }], { parent_tool_use_id: "toolu_1" }),
      success(),
    ]);
    await respond(q, hooks);
    expect(texts).toEqual([]);
  });

  it("résultat en erreur ou absent : la session échoue", async () => {
    await expect(
      respond(
        fakeQuery([success({ subtype: "error_max_turns", is_error: true })]),
        recorder().hooks,
      ),
    ).rejects.toThrow(/error_max_turns/);
    await expect(respond(fakeQuery([]), recorder().hooks)).rejects.toThrow(/sans résultat/);
  });

  it("trop de tours après du texte : fin coupée (truncated), avec la consommation", async () => {
    const { hooks, texts } = recorder();
    const q = fakeQuery([
      delta("Voici un début"),
      success({ subtype: "error_max_turns", is_error: true }),
    ]);
    const outcome = await respond(q, hooks);
    expect(texts.join("")).toBe("Voici un début");
    expect(outcome).toMatchObject({ truncated: true });
    expect(outcome.usage).toBeDefined();
  });

  it("trop de tours après une proposition acceptée, sans texte : fin coupée, pas une erreur", async () => {
    const { hooks, texts, proposals } = recorder();
    const q = fakeQuery([
      proposeCall({ title: "T" }),
      success({ subtype: "error_max_turns", is_error: true }),
    ]);
    const outcome = await respond(q, hooks);
    expect(proposals).toHaveLength(1);
    expect(texts).toEqual([]);
    expect(outcome).toMatchObject({ truncated: true });
  });

  it("trop de tours après une proposition refusée, sans texte : la session échoue", async () => {
    const hooks: CeoChatHooks = {
      onText: () => undefined,
      proposeTask: () => ({ accepted: false, message: "non" }),
      proposeRoutine: () => ({ accepted: false, message: "non" }),
      proposeRecruitment: () => ({ accepted: false, message: "non" }),
    };
    const q = fakeQuery([proposeCall(), success({ subtype: "error_max_turns", is_error: true })]);
    await expect(respond(q, hooks)).rejects.toThrow(/error_max_turns/);
  });

  it("erreur du flux : propagée, et la session est fermée", async () => {
    const q = fakeQuery([], new Error("réseau"));
    await expect(respond(q, recorder().hooks)).rejects.toThrow("réseau");
    expect(q.closes()).toBe(1);
  });

  it("coupure par la limite d'utilisation : CeoChatUsageLimitError", async () => {
    const q = fakeQuery([
      assistant([], {
        error: "rate_limit",
        rate_limit_info: { rateLimitType: "five_hour", status: "rejected" },
      }),
      success({ is_error: true, subtype: "error_during_execution" }),
    ]);
    await expect(respond(q, recorder().hooks)).rejects.toBeInstanceOf(CeoChatUsageLimitError);
  });

  it("le signal arrête la session : transmis au SDK, session fermée", async () => {
    const abort = new AbortController();
    const q = fakeQuery([success()]);
    abort.abort();
    await respond(q, recorder().hooks, abort.signal).catch(() => undefined);
    expect(q.calls[0]!.options?.abortController?.signal.aborted).toBe(true);
    expect(q.closes()).toBe(1);
  });

  it("un abandon en cours de route est relayé à l'AbortController du SDK", async () => {
    const abort = new AbortController();
    let sdkAbort: AbortController | undefined;
    let sdkCalled!: () => void;
    const called = new Promise<void>((resolve) => (sdkCalled = resolve));
    const queryFn: QueryFn = (params) => {
      sdkAbort = params.options?.abortController;
      sdkCalled();
      async function* gen() {
        // La session dure jusqu'à l'abandon relayé : elle ne peut pas finir avant lui.
        await new Promise<void>((resolve) => {
          if (sdkAbort?.signal.aborted) resolve();
          else sdkAbort?.signal.addEventListener("abort", () => resolve(), { once: true });
        });
        yield success() as unknown as SDKMessage;
      }
      return Object.assign(gen(), { close: () => {} }) as unknown as Query;
    };
    const running = new ClaudeCeoChatResponder(queryFn).respond(
      chatRequest(),
      recorder().hooks,
      abort.signal,
    );
    // Attendre l'appel réel au SDK (précédé d'un mkdtemp sur disque) plutôt qu'un délai fixe.
    await called;
    abort.abort();
    expect(sdkAbort?.signal.aborted).toBe(true);
    await running.catch(() => undefined);
  });
});
