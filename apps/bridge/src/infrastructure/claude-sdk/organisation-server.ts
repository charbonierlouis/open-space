import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import {
  CREATE_TASK_TOOL,
  LIST_TEAM_TOOL,
  MAX_AGENT_TASK_DESCRIPTION_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  ORGANISATION_MCP_SERVER_NAME,
} from "@open-space/shared/domain";
import { z } from "zod";
import type {
  OrganisationCallbacks,
  OrganisationToolResult,
} from "../../application/ports/agent-session-launcher";

/** Résultat d'un outil MCP, tel qu'attendu par `tool()` (sans dépendre de `@modelcontextprotocol/sdk`). */
type CallToolResult = Awaited<ReturnType<Parameters<typeof tool>[3]>>;

const text = (value: string, isError = false): CallToolResult => ({
  content: [{ type: "text", text: value }],
  ...(isError ? { isError: true } : {}),
});

const render = (result: OrganisationToolResult): CallToolResult =>
  result.ok ? text(result.text) : text(result.message, true);

export const LIST_TEAM_DESCRIPTION =
  "Lecture seule : liste les bureaux et les agents de l'entreprise (identifiant, nom, rôle, bureau) et le nombre de tâches que tu peux encore créer depuis cette tâche. Appelle-le avant create_task pour choisir un agent ou un bureau. Ne modifie rien.";

export const CREATE_TASK_DESCRIPTION = `Crée directement une tâche dans l'organisation, sans validation de l'utilisateur. Avec agentId (voir list_team), la tâche est confiée à cet agent (statut « À faire », dans son bureau) et part dès qu'il est libre ; sans agentId, elle va dans le Backlog du bureau indiqué (officeId), sinon de celui de ta tâche. Le titre fait au plus ${MAX_TASK_TITLE_LENGTH} caractères. Nombre de créations limité par tâche : ne crée que ce qui est utile, une tâche à la fois. Le résultat donne l'identifiant de la tâche créée, ou la raison du refus.`;

/**
 * Gestionnaires des outils : transmettent l'entrée BRUTE au cœur (qui la valide). Un refus revient
 * à l'agent comme erreur d'outil, qu'il peut corriger ; une exception n'expose ni trace ni cause.
 */
export function organisationToolHandlers(callbacks: OrganisationCallbacks): {
  listTeam: () => Promise<CallToolResult>;
  createTask: (args: unknown) => Promise<CallToolResult>;
} {
  return {
    listTeam: async () => {
      try {
        return render(callbacks.listTeam());
      } catch {
        return text("L'équipe n'a pas pu être lue.", true);
      }
    },
    createTask: async (args) => {
      try {
        return render(await callbacks.createTask(args));
      } catch {
        return text("La tâche n'a pas pu être créée.", true);
      }
    },
  };
}

/**
 * Serveur MCP en processus (`open_space_organisation`) : `list_team` (lecture du contexte) et
 * `create_task`. Les schémas ne sont qu'une aide pour l'agent : la validation (non fiable) est
 * refaite par le cœur.
 */
export function createOrganisationServer(callbacks: OrganisationCallbacks) {
  const handlers = organisationToolHandlers(callbacks);
  return createSdkMcpServer({
    name: ORGANISATION_MCP_SERVER_NAME,
    tools: [
      tool(LIST_TEAM_TOOL, LIST_TEAM_DESCRIPTION, {}, () => handlers.listTeam(), {
        annotations: { readOnlyHint: true },
      }),
      tool(
        CREATE_TASK_TOOL,
        CREATE_TASK_DESCRIPTION,
        {
          title: z
            .string()
            .describe(`Titre de la tâche (au plus ${MAX_TASK_TITLE_LENGTH} caractères)`),
          description: z
            .string()
            .optional()
            .describe(
              `Détails de la tâche (au plus ${MAX_AGENT_TASK_DESCRIPTION_LENGTH} caractères)`,
            ),
          agentId: z
            .string()
            .optional()
            .describe("Identifiant de l'agent à qui confier la tâche (list_team)"),
          officeId: z
            .string()
            .optional()
            .describe("Bureau du Backlog si aucun agent n'est choisi (list_team)"),
        },
        (args) => handlers.createTask(args),
      ),
    ],
  });
}
