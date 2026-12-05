import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { DECLARE_DELIVERABLE_TOOL, DELIVERABLE_MCP_SERVER_NAME } from "@open-space/shared/domain";
import { z } from "zod";
import type { SessionCallbacks } from "../../application/ports/agent-session-launcher";

/** Résultat d'un outil MCP, tel qu'attendu par `tool()` (sans dépendre de `@modelcontextprotocol/sdk`). */
type CallToolResult = Awaited<ReturnType<Parameters<typeof tool>[3]>>;

const text = (value: string, isError = false): CallToolResult => ({
  content: [{ type: "text", text: value }],
  ...(isError ? { isError: true } : {}),
});

export const DECLARE_DELIVERABLE_DESCRIPTION =
  "Sert à mettre en avant un fichier livré (maquette, plan, schéma, tableau, rapport…) pour que l'utilisateur le retrouve et l'ouvre depuis l'application. Appelle-le pour chaque fichier que ton travail livre, une fois qu'il existe ; les fichiers que tu crées avec Write sont déjà repérés, mais cet outil permet d'ajouter un titre lisible ou de livrer un fichier modifié ou produit autrement. Le fichier doit exister dans le dossier de travail (chemin relatif de préférence) ; les fichiers de secrets, de clés et le dossier .git sont refusés.";

/**
 * Gestionnaire de l'outil : transmet l'entrée BRUTE au cœur (qui la valide). Un refus revient à
 * l'agent comme erreur d'outil, qu'il peut corriger ; une exception n'expose ni trace ni cause.
 */
export function deliverableToolHandler(
  declare: SessionCallbacks["declareDeliverable"],
): (args: unknown) => Promise<CallToolResult> {
  return async (args) => {
    try {
      const result = declare(args);
      return result.accepted ? text("Livrable enregistré.") : text(result.message, true);
    } catch {
      return text("Le livrable n'a pas pu être enregistré.", true);
    }
  };
}

/**
 * Serveur MCP en processus (`open_space_deliverables`) exposant le seul outil `declare_deliverable`.
 * Le schéma n'est qu'une aide pour l'agent : la validation (non fiable) est refaite par le cœur.
 */
export function createDeliverableServer(declare: SessionCallbacks["declareDeliverable"]) {
  const handle = deliverableToolHandler(declare);
  return createSdkMcpServer({
    name: DELIVERABLE_MCP_SERVER_NAME,
    tools: [
      tool(
        DECLARE_DELIVERABLE_TOOL,
        DECLARE_DELIVERABLE_DESCRIPTION,
        {
          path: z.string().describe("Chemin du fichier, relatif au dossier de travail"),
          title: z.string().optional().describe("Titre lisible du livrable (facultatif)"),
        },
        (args) => handle(args),
      ),
    ],
  });
}
