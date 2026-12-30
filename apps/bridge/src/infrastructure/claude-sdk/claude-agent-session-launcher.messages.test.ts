import type { Options, Query, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import type { SessionCallbacks } from "../../application/ports/agent-session-launcher";
import type { SessionMessage } from "../../domain/sessions/session-message";
import { ClaudeAgentSessionLauncher, type QueryFn } from "./claude-agent-session-launcher";

/** Moteur simulé, piloté à la main : lit l'entrée en flux, émet ce que le test lui donne. */
function engine() {
  const received: SDKUserMessage[] = [];
  const queue: SDKMessage[] = [];
  let wake: () => void = () => {};
  let inputClosed = false;
  let options: Options | undefined;
  let interrupts = 0;
  const queryFn: QueryFn = (params) => {
    options = params.options;
    void (async () => {
      for await (const m of params.prompt as AsyncIterable<SDKUserMessage>) received.push(m);
      inputClosed = true;
      wake();
    })();
    async function* gen() {
      for (;;) {
        while (queue.length > 0) yield queue.shift()!;
        // Comme la CLI : sans entrée à venir, le flux de sortie se termine.
        if (inputClosed) return;
        await new Promise<void>((resolve) => (wake = resolve));
      }
    }
    return Object.assign(gen(), {
      close: () => {},
      interrupt: () => {
        interrupts += 1;
        return Promise.reject(new Error("déjà arrêté"));
      },
    }) as unknown as Query;
  };
  return {
    queryFn,
    received,
    emit: (...messages: unknown[]) => {
      queue.push(...(messages as SDKMessage[]));
      wake();
    },
    get inputClosed() {
      return inputClosed;
    },
    get interrupts() {
      return interrupts;
    },
    get options() {
      return options;
    },
  };
}

const callbacks: SessionCallbacks = {
  guard: async () => ({ decision: "none" }),
  askPermission: async () => ({ behavior: "allow" }),
  recordVerdict: () => ({ accepted: true }),
  declareDeliverable: () => ({ accepted: true }),
  reportMcpServers: () => {},
  runBrowserTool: async () => ({ ok: false, message: "" }),
};

const flush = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

function start(resume?: string) {
  const e = engine();
  const conversations: string[] = [];
  const session = new ClaudeAgentSessionLauncher(e.queryFn).launch(
    {
      spec: {
        agentId: "a1",
        systemPrompt: "",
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
      ...(resume === undefined ? {} : { resume }),
    },
    { ...callbacks, conversationStarted: (id) => conversations.push(id) },
    new AbortController().signal,
  );
  const out: SessionMessage[] = [];
  let ended = false;
  void (async () => {
    for await (const m of session) out.push(m);
    ended = true;
  })();
  return { e, session, out, conversations, ended: () => ended };
}

const init = (capabilities: string[] = ["msg_lifecycle_v1"]) => ({
  type: "system",
  subtype: "init",
  session_id: "s1",
  capabilities,
});
const lifecycle = (uuid: string, state: string) => ({
  type: "command_lifecycle",
  command_uuid: uuid,
  state,
});
const result = (text: string, cost: number) => ({
  type: "result",
  subtype: "success",
  is_error: false,
  result: text,
  duration_ms: 10,
  num_turns: 1,
  total_cost_usd: cost,
  usage: {
    input_tokens: 5,
    output_tokens: 2,
    cache_read_input_tokens: 1,
    cache_creation_input_tokens: 0,
  },
});
const uuidOf = (e: ReturnType<typeof engine>, index: number) => e.received[index]!.uuid!;

describe("ClaudeAgentSessionLauncher — messages pendant la tâche (#420)", () => {
  it("sans message : le premier résultat termine la session et ferme l'entrée", async () => {
    const { e, session, out, ended } = start();
    await flush();
    expect(e.received).toHaveLength(1);
    expect(e.received[0]).toMatchObject({ type: "user", message: { role: "user", content: "go" } });
    expect(e.received[0]).not.toHaveProperty("client_composed");
    e.emit(init(), result("fini", 0.1));
    await flush();
    expect(out).toMatchObject([{ kind: "completed", result: "fini", usage: { costUsd: 0.1 } }]);
    expect(e.inputClosed).toBe(true);
    expect(ended()).toBe(true);
    expect(session.send("m1", "trop tard")).toBe(false);
  });

  it("ajoute le message au flux, tel quel et sans développement par le moteur", async () => {
    const { e, session } = start();
    e.emit(init());
    expect(session.send("m1", "le bleu")).toBe(true);
    await flush();
    expect(e.received[1]).toMatchObject({
      message: { role: "user", content: "le bleu" },
      client_composed: true,
    });
    expect(uuidOf(e, 1)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("message lu entre deux outils : lecture annoncée, un seul résultat final", async () => {
    const { e, session, out, ended } = start();
    e.emit(init());
    session.send("m1", "le bleu");
    await flush();
    e.emit(lifecycle(uuidOf(e, 1), "queued"), lifecycle(uuidOf(e, 1), "started"));
    e.emit(result("fini en bleu", 0.1));
    await flush();
    expect(out).toMatchObject([
      { kind: "message_read", messageId: "m1" },
      { kind: "completed", result: "fini en bleu" },
    ]);
    expect(ended()).toBe(true);
  });

  it("résultat rendu avant la lecture : retenu, le tour suivant donne le résultat final", async () => {
    const { e, session, out, ended } = start();
    e.emit(init());
    session.send("m1", "le bleu");
    await flush();
    e.emit(result("sans le bleu", 0.1));
    await flush();
    expect(out).toEqual([]);
    expect(e.inputClosed).toBe(false);
    e.emit(lifecycle(uuidOf(e, 1), "started"), result("avec le bleu", 0.3));
    await flush();
    expect(out).toMatchObject([
      { kind: "message_read", messageId: "m1" },
      {
        kind: "completed",
        // Le compte rendu du premier tour est gardé, la réponse au message le suit.
        result: ["sans le bleu", "avec le bleu"].join("\n\n"),
        // Jetons additionnés ; le coût du SDK est déjà cumulé sur la session.
        usage: { inputTokens: 10, outputTokens: 4, numTurns: 2, durationMs: 20, costUsd: 0.3 },
      },
    ]);
    expect(ended()).toBe(true);
  });

  it("message écarté par le moteur après le résultat : la session se termine quand même", async () => {
    const { e, session, out, ended } = start();
    e.emit(init());
    session.send("m1", "le bleu");
    await flush();
    e.emit(result("fini", 0.1), lifecycle(uuidOf(e, 1), "cancelled"));
    await flush();
    expect(out).toMatchObject([{ kind: "completed", result: "fini" }]);
    expect(ended()).toBe(true);
  });

  it("moteur sans suivi de lecture : l'entrée est fermée, les résultats sont réunis", async () => {
    const { e, session, out, ended } = start();
    e.emit(init([]));
    session.send("m1", "le bleu");
    await flush();
    e.emit(result("sans", 0.1), result("avec", 0.2));
    await flush();
    expect(out).toMatchObject([{ kind: "completed", result: ["sans", "avec"].join("\n\n") }]);
    expect(ended()).toBe(true);
  });

  it("un échec termine la session même si un message attend", async () => {
    const { e, session, out, ended } = start();
    e.emit(init());
    session.send("m1", "le bleu");
    await flush();
    e.emit({ ...result("", 0.1), subtype: "error_max_turns" });
    await flush();
    expect(out).toMatchObject([{ kind: "failed", reason: "max_turns" }]);
    expect(ended()).toBe(true);
  });

  it("tour sans texte : le compte rendu précédent est gardé tel quel", async () => {
    const { e, session, out } = start();
    e.emit(init());
    session.send("m1", "merci");
    await flush();
    e.emit(result("rapport", 0.1), lifecycle(uuidOf(e, 1), "started"), result("", 0.2));
    await flush();
    expect(out.at(-1)).toMatchObject({ kind: "completed", result: "rapport" });
  });

  it("succès retenu puis échec : la consommation des deux tours est comptée", async () => {
    const { e, session, out } = start();
    e.emit(init());
    session.send("m1", "le bleu");
    await flush();
    e.emit(result("sans", 0.1), lifecycle(uuidOf(e, 1), "started"), {
      ...result("", 0.3),
      subtype: "error_max_turns",
    });
    await flush();
    expect(out.at(-1)).toMatchObject({
      kind: "failed",
      reason: "max_turns",
      usage: { inputTokens: 10, outputTokens: 4, numTurns: 2, durationMs: 20, costUsd: 0.3 },
    });
  });

  it("succès retenu puis panne du moteur : la consommation du premier tour reste comptée", async () => {
    const { e, session, out } = start();
    e.emit(init());
    session.send("m1", "le bleu");
    await flush();
    // Un message illisible fait lever la boucle, comme une panne du moteur.
    e.emit(result("sans", 0.1), null);
    await flush();
    expect(out).toMatchObject([
      { kind: "failed", reason: "execution_error", usage: { inputTokens: 5, costUsd: 0.1 } },
    ]);
  });
});

describe("ClaudeAgentSessionLauncher — pause et reprise (#422)", () => {
  it("transmet la conversation à reprendre, seulement s'il y en a une", () => {
    expect(start("conv-1").e.options!.resume).toBe("conv-1");
    expect(start().e.options!).not.toHaveProperty("resume");
  });

  it("annonce la conversation une fois l'échange commencé, pas au seul démarrage", async () => {
    const { e, conversations } = start();
    e.emit(init());
    await flush();
    expect(conversations).toEqual([]);
    const reply = {
      type: "assistant",
      session_id: "s1",
      parent_tool_use_id: null,
      message: { content: [{ type: "text", text: "a" }] },
    };
    e.emit(reply, reply);
    await flush();
    expect(conversations).toEqual(["s1"]);
  });

  it("interrompt le moteur sans jamais lever, même s'il est déjà arrêté", async () => {
    const { e, session } = start();
    session.interrupt();
    await flush();
    expect(e.interrupts).toBe(1);
  });
});
