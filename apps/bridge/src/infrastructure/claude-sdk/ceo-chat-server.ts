import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { CeoChatHooks } from "../../application/ports/ceo-chat-responder";
import {
  CEO_CHAT_TASK_STATUSES,
  type CeoChatContext,
} from "../../domain/ceo/chat/ceo-chat-request";
import { CEO_CHAT_SERVER_NAME } from "./ceo-chat-session-options";

/** Résultat d'un outil MCP, tel qu'attendu par `tool()` (sans dépendre de `@modelcontextprotocol/sdk`). */
type CallToolResult = Awaited<ReturnType<Parameters<typeof tool>[3]>>;

const json = (value: unknown): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value) }],
});

const refusal = (message: string): CallToolResult => ({
  content: [{ type: "text", text: message }],
  isError: true,
});

const optionalString = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

/**
 * Les quatre outils internes du CEO, en processus. Les trois premiers ne lisent QUE le contexte
 * transmis par le navigateur (rien d'autre : ni fichier, ni réseau, ni serveur). `propose_task`
 * rend une proposition au cas d'usage, qui la valide : elle ne crée rien. Les schémas ne sont qu'une
 * aide pour le modèle ; les arguments restent non fiables et sont relus défensivement.
 */
export function createCeoChatTools(context: CeoChatContext, hooks: CeoChatHooks) {
  return [
    tool(
      "list_team",
      "Liste les agents de l'équipe qui peuvent recevoir une tâche : identifiant, nom, rôle, bureau, projet et occupé ou libre.",
      {},
      async () =>
        json({
          team: context.team.map((member) => ({
            agentId: member.agentId,
            name: member.name,
            role: member.role,
            officeId: member.officeId,
            office: member.officeName,
            project: member.project,
            busy: member.busy,
          })),
        }),
    ),
    tool(
      "list_tasks",
      "Liste les tâches de l'entreprise (titre, statut, bureau, agent, échec de la dernière tentative), les non terminées d'abord. Filtres facultatifs : statut, bureau, agent.",
      {
        status: z.enum(CEO_CHAT_TASK_STATUSES as [string, ...string[]]).optional(),
        officeId: z.string().optional(),
        agentId: z.string().optional(),
      },
      async (args) => {
        const { status, officeId, agentId } = args as Record<string, unknown>;
        const tasks = context.tasks.filter(
          (task) =>
            (optionalString(status) === undefined || task.status === status) &&
            (optionalString(officeId) === undefined || task.officeId === officeId) &&
            (optionalString(agentId) === undefined || task.agentId === agentId),
        );
        return json({ tasks, truncated: context.tasksTruncated });
      },
    ),
    tool(
      "list_routines",
      "Liste les routines de l'entreprise (titre, active ou non, bureau, responsable, planning, prochaine exécution en millisecondes depuis l'epoch). `activeOnly` : seulement les routines actives.",
      { activeOnly: z.boolean().optional() },
      async (args) => {
        const { activeOnly } = args as Record<string, unknown>;
        const routines = context.routines.filter(
          (routine) => activeOnly !== true || routine.active,
        );
        return json({ now: context.now, routines, truncated: context.routinesTruncated });
      },
    ),
    tool(
      "propose_task",
      "Propose à l'utilisateur de créer une tâche pour un agent de l'équipe. Ne crée rien : l'utilisateur confirme d'un clic. Au plus une proposition par réponse ; refusée si l'agent ou son bureau sont inconnus.",
      {
        title: z.string().describe("Titre court de la tâche"),
        description: z.string().optional().describe("Consigne détaillée (facultative)"),
        officeId: z.string().describe("Bureau de l'agent choisi"),
        agentId: z.string().describe("agentId exact d'un membre de l'équipe"),
        reason: z.string().describe("Pourquoi cet agent, en une ou deux phrases"),
      },
      async (args) => {
        const verdict = hooks.proposeTask(args);
        return verdict.accepted
          ? json({ ok: true, message: "Proposition transmise à l'utilisateur." })
          : refusal(`Proposition refusée : ${verdict.message}`);
      },
    ),
  ];
}

/** Serveur MCP en processus du CEO : exactement les quatre outils ci-dessus. */
export function createCeoChatServer(context: CeoChatContext, hooks: CeoChatHooks) {
  return createSdkMcpServer({
    name: CEO_CHAT_SERVER_NAME,
    tools: createCeoChatTools(context, hooks),
  });
}
