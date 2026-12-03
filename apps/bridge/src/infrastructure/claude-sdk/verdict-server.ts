import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { SessionCallbacks } from "../../application/ports/agent-session-launcher";
import { VERDICT_SERVER_NAME, VERDICT_TOOL_NAME_SHORT } from "../../domain/sessions/step-verdict";

/** Résultat d'un outil MCP, tel qu'attendu par `tool()` (sans dépendre de `@modelcontextprotocol/sdk`). */
type CallToolResult = Awaited<ReturnType<Parameters<typeof tool>[3]>>;

const text = (value: string, isError = false): CallToolResult => ({
  content: [{ type: "text", text: value }],
  ...(isError ? { isError: true } : {}),
});

/**
 * Gestionnaire de l'outil de verdict : transmet l'entrée au cœur (qui la valide) et traduit sa
 * réponse. Un refus revient à l'agent comme erreur d'outil, qu'il peut corriger dans la session.
 */
export function verdictToolHandler(
  recordVerdict: SessionCallbacks["recordVerdict"],
): (args: unknown) => Promise<CallToolResult> {
  return async (args) => {
    const result = recordVerdict(args);
    return result.accepted ? text("Verdict enregistré.") : text(result.message, true);
  };
}

/**
 * Serveur MCP en processus (`open_space`) exposant le seul outil `submit_verdict`, proposé aux
 * étapes de contrôle uniquement. Le schéma n'est qu'une aide pour l'agent : la validation (non
 * fiable) est refaite par le domaine.
 */
export function createVerdictServer(recordVerdict: SessionCallbacks["recordVerdict"]) {
  const handle = verdictToolHandler(recordVerdict);
  return createSdkMcpServer({
    name: VERDICT_SERVER_NAME,
    tools: [
      tool(
        VERDICT_TOOL_NAME_SHORT,
        'Rend le verdict de cette étape de contrôle : "ok" (c\'est bon) ou "ko" (ce n\'est pas bon), avec un commentaire. Peut être rappelé pour se raviser ; le dernier verdict valide fait foi.',
        {
          verdict: z.enum(["ok", "ko"]).describe('"ok" si c\'est bon, "ko" sinon'),
          comment: z.string().describe("Justification, ou remarques à corriger"),
        },
        (args) => handle(args),
      ),
    ],
  });
}
