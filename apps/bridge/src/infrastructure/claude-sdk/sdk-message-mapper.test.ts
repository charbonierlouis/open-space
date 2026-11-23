import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { errorMessage, flattenToolResultContent, mapSdkMessage } from "./sdk-message-mapper";

const sdk = (message: unknown) => mapSdkMessage(message as SDKMessage);

const assistant = (content: unknown[], parent: unknown = null) => ({
  type: "assistant",
  parent_tool_use_id: parent,
  message: { content },
});

const user = (content: unknown, parent: unknown = null) => ({
  type: "user",
  parent_tool_use_id: parent,
  message: { content },
});

const result = (over: Record<string, unknown> = {}) => ({
  type: "result",
  subtype: "success",
  is_error: false,
  result: "fini",
  duration_ms: 12,
  num_turns: 2,
  total_cost_usd: 0.01,
  usage: {
    input_tokens: 1,
    output_tokens: 2,
    cache_read_input_tokens: 3,
    cache_creation_input_tokens: 4,
  },
  ...over,
});

describe("mapSdkMessage — assistant", () => {
  it("texte et appels d'outils, dans l'ordre ; thinking ignoré", () => {
    expect(
      sdk(
        assistant([
          { type: "thinking", thinking: "hmm" },
          { type: "text", text: "salut" },
          { type: "tool_use", id: "u1", name: "Read", input: { file_path: "a" } },
        ]),
      ),
    ).toEqual([
      { kind: "text", text: "salut" },
      { kind: "tool_use", toolUseId: "u1", tool: "Read", input: { file_path: "a" } },
    ]);
  });

  it("ignore les blocs mal formés (texte non chaîne, tool_use sans id)", () => {
    expect(
      sdk(
        assistant([
          { type: "text", text: 3 },
          { type: "tool_use", name: "Read" },
        ]),
      ),
    ).toEqual([]);
  });

  it("ignore les messages d'un sous-agent (parent_tool_use_id)", () => {
    expect(sdk(assistant([{ type: "text", text: "interne" }], "p1"))).toEqual([]);
    expect(sdk(user([{ type: "tool_result", tool_use_id: "u1", content: "x" }], "p1"))).toEqual([]);
  });

  it("parent_tool_use_id absent : message de l'agent lui-même", () => {
    expect(sdk({ type: "assistant", message: { content: [{ type: "text", text: "a" }] } })).toEqual(
      [{ kind: "text", text: "a" }],
    );
  });
});

describe("mapSdkMessage — user", () => {
  it("regroupe les tool_result d'un message", () => {
    expect(
      sdk(
        user([
          { type: "tool_result", tool_use_id: "u1", content: "ok" },
          {
            type: "tool_result",
            tool_use_id: "u2",
            content: [{ type: "text", text: "non" }],
            is_error: true,
          },
          { type: "text", text: "ignoré" },
          { type: "tool_result", content: "sans id" },
        ]),
      ),
    ).toEqual([
      {
        kind: "tool_results",
        results: [
          { toolUseId: "u1", isError: false, content: "ok" },
          { toolUseId: "u2", isError: true, content: "non" },
        ],
      },
    ]);
  });

  it("ignore un message utilisateur sans tool_result ou au contenu non tableau", () => {
    expect(sdk(user([{ type: "text", text: "hello" }]))).toEqual([]);
    expect(sdk(user("texte"))).toEqual([]);
  });
});

describe("mapSdkMessage — result", () => {
  const usage = {
    inputTokens: 1,
    outputTokens: 2,
    cacheReadInputTokens: 3,
    cacheCreationInputTokens: 4,
    costUsd: 0.01,
    durationMs: 12,
    numTurns: 2,
  };

  it("succès", () => {
    expect(sdk(result())).toEqual([{ kind: "completed", result: "fini", usage }]);
  });

  it("consommation absente : zéros", () => {
    expect(sdk({ type: "result", subtype: "success", is_error: false, result: "r" })).toEqual([
      {
        kind: "completed",
        result: "r",
        usage: {
          inputTokens: 0,
          outputTokens: 0,
          cacheReadInputTokens: 0,
          cacheCreationInputTokens: 0,
          costUsd: 0,
          durationMs: 0,
          numTurns: 0,
        },
      },
    ]);
  });

  it("nombre maximal de tours", () => {
    expect(sdk(result({ subtype: "error_max_turns" }))).toEqual([
      { kind: "failed", reason: "max_turns", message: "nombre maximal de tours atteint", usage },
    ]);
  });

  it("erreur d'exécution : erreurs jointes, sinon sous-type", () => {
    expect(sdk(result({ subtype: "error_during_execution", errors: ["a", "b"] }))[0]).toMatchObject(
      {
        kind: "failed",
        reason: "execution_error",
        message: "a ; b",
        usage,
      },
    );
    expect(sdk(result({ subtype: "error_during_execution", errors: [] }))[0]).toMatchObject({
      message: "error_during_execution",
    });
  });

  it("succès marqué en erreur : le texte du résultat, sinon un message par défaut", () => {
    expect(sdk(result({ is_error: true, result: "quota" }))[0]).toMatchObject({
      kind: "failed",
      message: "quota",
    });
    expect(sdk(result({ is_error: true, result: "" }))[0]).toMatchObject({
      message: "erreur d'exécution",
    });
  });

  it("types inconnus ignorés", () => {
    expect(sdk({ type: "system", subtype: "init" })).toEqual([]);
  });
});

describe("flattenToolResultContent", () => {
  it("chaîne, blocs texte, blocs non texte, valeurs invalides", () => {
    expect(flattenToolResultContent("brut")).toBe("brut");
    expect(
      flattenToolResultContent([
        { type: "text", text: "a" },
        { type: "image", source: {} },
        "pas un bloc",
        null,
        { text: "sans type" },
        { type: "text", text: 4 },
      ]),
    ).toBe("a\n[image]\n[text]");
    expect(flattenToolResultContent(undefined)).toBe("");
    expect(flattenToolResultContent(42)).toBe("");
  });
});

describe("errorMessage", () => {
  it("message d'une Error, sinon conversion en texte", () => {
    expect(errorMessage(new Error("boum"))).toBe("boum");
    expect(errorMessage("texte")).toBe("texte");
    expect(errorMessage(12)).toBe("12");
  });
});
