import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { mapSdkMessage } from "./sdk-message-mapper";

const sdk = (message: unknown) => mapSdkMessage(message as SDKMessage, {});

const result = (extra: Record<string, unknown>) => ({
  type: "result",
  uuid: "u",
  session_id: "s",
  duration_ms: 1,
  num_turns: 0,
  total_cost_usd: 0,
  usage: {},
  ...extra,
});

describe("mapSdkMessage : non connecté (#216)", () => {
  it("résultat en erreur « Not logged in » : not_signed_in, message du bridge (pas l'erreur brute)", () => {
    const [message] = sdk(
      result({ subtype: "success", is_error: true, result: "Not logged in · Please run /login" }),
    );
    expect(message).toMatchObject({
      kind: "failed",
      reason: "not_signed_in",
      message: "Claude n'est pas connecté sur cet ordinateur",
    });
    expect(JSON.stringify(message)).not.toContain("Please run");
  });

  it("clé d'API invalide : not_signed_in", () => {
    const [message] = sdk(
      result({
        subtype: "success",
        is_error: true,
        result: "Invalid API key · Fix external API key",
      }),
    );
    expect(message).toMatchObject({ kind: "failed", reason: "not_signed_in" });
  });

  it("échec d'authentification d'un outil tiers : reste execution_error", () => {
    const [message] = sdk(
      result({
        subtype: "error_during_execution",
        is_error: true,
        errors: ["MCP server github: authentication failed"],
      }),
    );
    expect(message).toMatchObject({ kind: "failed", reason: "execution_error" });
  });

  it("erreurs d'exécution listées : not_signed_in si l'une est un défaut d'identifiants", () => {
    const [message] = sdk(
      result({
        subtype: "error_during_execution",
        is_error: true,
        errors: ["OAuth token has expired"],
      }),
    );
    expect(message).toMatchObject({ kind: "failed", reason: "not_signed_in" });
  });

  it("une autre erreur reste execution_error avec son détail", () => {
    const [message] = sdk(
      result({ subtype: "error_during_execution", is_error: true, errors: ["disque plein"] }),
    );
    expect(message).toMatchObject({
      kind: "failed",
      reason: "execution_error",
      message: "disque plein",
    });
  });
});
