import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CeoRequest } from "../../domain/ceo/ceo-request";
import { ClaudeCeoDecider } from "./claude-ceo-decider";
import type { QueryFn, SessionPrompt } from "./claude-agent-session-launcher";

const request: CeoRequest = {
  requestId: "r1",
  task: { id: "t1", title: "Corriger", description: "" },
  team: [],
  model: "claude-sonnet-5",
};

const success = (extra: Record<string, unknown> = {}) => ({
  type: "result",
  subtype: "success",
  is_error: false,
  result: "",
  usage: { input_tokens: 10, output_tokens: 20 },
  total_cost_usd: 0.02,
  duration_ms: 1200,
  num_turns: 1,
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
      for (const m of messages) yield m as SDKMessage;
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

const decide = (q: ReturnType<typeof fakeQuery>, signal = new AbortController().signal) =>
  new ClaudeCeoDecider(q.queryFn).decide(request, signal);

describe("ClaudeCeoDecider", () => {
  it("renvoie la sortie structurée et l'usage du SDK", async () => {
    const structured = { kind: "assign", agentId: "a1", reason: "Front" };
    const q = fakeQuery([success({ structured_output: structured })]);
    const answer = await decide(q);
    expect(answer.raw).toEqual(structured);
    expect(answer.usage).toEqual({
      inputTokens: 10,
      outputTokens: 20,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      costUsd: 0.02,
      durationMs: 1200,
      numTurns: 1,
    });
  });

  it("à défaut de sortie structurée, extrait un JSON strict du texte (éventuellement en bloc de code)", async () => {
    const json = '{"kind":"hire","suggestedRole":"Designer","reason":"Aucun profil"}';
    for (const result of [json, `\`\`\`json\n${json}\n\`\`\``]) {
      const answer = await decide(fakeQuery([success({ result })]));
      expect(answer.raw).toEqual({
        kind: "hire",
        suggestedRole: "Designer",
        reason: "Aucun profil",
      });
    }
  });

  it("texte non JSON : réponse brute absente (le cas d'usage la refusera)", async () => {
    const answer = await decide(fakeQuery([success({ result: "Je ne sais pas, désolé" })]));
    expect(answer.raw).toBeUndefined();
  });

  it("repli JSON : refuse tout texte autour du JSON ou plusieurs blocs", async () => {
    const json = '{"kind":"hire","suggestedRole":"Designer","reason":"Aucun profil"}';
    const bloc = `\`\`\`json\n${json}\n\`\`\``;
    for (const result of [
      `Voici ma décision : ${json}`,
      `${json}\nMerci !`,
      `Voici :\n${bloc}`,
      `${bloc}\nEt voilà.`,
      `${bloc}\n${bloc}`,
      `${bloc}\nTexte\n${bloc}`,
    ]) {
      const answer = await decide(fakeQuery([success({ result })]));
      expect(answer.raw, result).toBeUndefined();
    }
  });

  it("session configurée sans outil, avec le modèle reçu et un dossier neutre existant", async () => {
    const q = fakeQuery([success({ structured_output: {} })]);
    await decide(q);
    const call = q.calls[0]!;
    expect(call.options?.tools).toEqual([]);
    expect(call.options?.allowedTools).toEqual([]);
    expect(call.options?.model).toBe("claude-sonnet-5");
    expect(call.prompt).toContain("Corriger");
    expect(call.cwdExisted).toBe(true);
    expect(call.options?.cwd).not.toBe(process.cwd());
  });

  it("supprime le dossier temporaire et ferme la requête à la fin", async () => {
    const q = fakeQuery([success({ structured_output: {} })]);
    await decide(q);
    expect(existsSync(q.calls[0]!.options!.cwd!)).toBe(false);
    expect(q.closes()).toBe(1);
  });

  it("résultat en erreur : rejette avec un message du SDK", async () => {
    const q = fakeQuery([
      { type: "result", subtype: "error_during_execution", is_error: true, errors: ["boom"] },
    ]);
    await expect(decide(q)).rejects.toThrow();
    expect(existsSync(q.calls[0]!.options!.cwd!)).toBe(false);
  });

  it("flux sans résultat : rejette", async () => {
    await expect(decide(fakeQuery([]))).rejects.toThrow(/résultat/);
  });

  it("erreur du flux : rejette", async () => {
    await expect(decide(fakeQuery([], new Error("réseau")))).rejects.toThrow("réseau");
  });

  it("le signal d'arrêt interrompt la requête du SDK", async () => {
    const stop = new AbortController();
    const q = fakeQuery([success({ structured_output: {} })]);
    const pending = decide(q, stop.signal);
    stop.abort();
    await pending;
    expect(q.calls[0]!.options!.abortController!.signal.aborted).toBe(true);
  });
});

describe("ClaudeCeoDecider : binaire Claude (#81)", () => {
  it("transmet le binaire Claude configuré au SDK", async () => {
    const q = fakeQuery([
      success({ structured_output: { kind: "hire", suggestedRole: "x", reason: "y" } }),
    ]);
    await new ClaudeCeoDecider(q.queryFn, { claudeExecutable: "/app/claude" }).decide(
      request,
      new AbortController().signal,
    );
    expect(q.calls[0]!.options?.pathToClaudeCodeExecutable).toBe("/app/claude");
  });

  it("sans binaire configuré, laisse le SDK le trouver", async () => {
    const q = fakeQuery([
      success({ structured_output: { kind: "hire", suggestedRole: "x", reason: "y" } }),
    ]);
    await decide(q);
    expect(q.calls[0]!.options).not.toHaveProperty("pathToClaudeCodeExecutable");
  });
});
