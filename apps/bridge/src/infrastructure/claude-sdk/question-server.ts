import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import {
  ASK_USER_TOOL,
  MAX_AGENT_QUESTION_LENGTH,
  QUESTION_MCP_SERVER_NAME,
} from "@open-space/shared/domain";
import { z } from "zod";
import type { SessionCallbacks } from "../../application/ports/agent-session-launcher";

/** Résultat d'un outil MCP, tel qu'attendu par `tool()` (sans dépendre de `@modelcontextprotocol/sdk`). */
type CallToolResult = Awaited<ReturnType<Parameters<typeof tool>[3]>>;
type AskUser = NonNullable<SessionCallbacks["askUser"]>;

const text = (value: string, isError = false): CallToolResult => ({
  content: [{ type: "text", text: value }],
  ...(isError ? { isError: true } : {}),
});

const ASK_USER_DESCRIPTION =
  "Pose une question à l'utilisateur quand une information que lui seul possède te bloque. L'appel arrête ta session : la tâche reprendra dans une nouvelle session, avec la réponse. Enregistre d'abord ton travail dans les fichiers, et pose une seule question, compréhensible sans contexte.";

/**
 * Gestionnaire de l'outil : transmet l'entrée BRUTE au cœur (qui la valide). Un refus revient à
 * l'agent comme erreur d'outil, qu'il peut corriger ; une exception n'expose ni trace ni cause.
 */
export function questionToolHandler(ask: AskUser): (args: unknown) => Promise<CallToolResult> {
  return async (args) => {
    try {
      const result = ask(args);
      return result.accepted
        ? text("Question transmise à l'utilisateur. Arrête-toi ici.")
        : text(result.message, true);
    } catch {
      return text("La question n'a pas pu être posée.", true);
    }
  };
}

/**
 * Serveur MCP en processus (`open_space_questions`) exposant le seul outil `ask_user`. Le schéma n'est
 * qu'une aide pour l'agent : la validation (non fiable) est refaite par le cœur.
 */
export function createQuestionServer(ask: AskUser) {
  const handle = questionToolHandler(ask);
  return createSdkMcpServer({
    name: QUESTION_MCP_SERVER_NAME,
    tools: [
      tool(
        ASK_USER_TOOL,
        ASK_USER_DESCRIPTION,
        {
          question: z
            .string()
            .describe(`La question, au plus ${MAX_AGENT_QUESTION_LENGTH} caractères`),
        },
        (args) => handle(args),
      ),
    ],
  });
}
