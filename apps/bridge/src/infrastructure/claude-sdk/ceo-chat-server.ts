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
 * Les outils internes du CEO, en processus (quatre, plus `propose_routine` dès le protocole 30). Les trois premiers ne lisent QUE le contexte
 * transmis par le navigateur (rien d'autre : ni fichier, ni réseau, ni serveur). `propose_task` et `propose_routine`
 * rendent une proposition au cas d'usage, qui la valide : elle ne crée rien. Les schémas ne sont qu'une
 * aide pour le modèle ; les arguments restent non fiables et sont relus défensivement.
 */
/** `routineProposals` : `propose_routine` n'est déclaré que si le site annonce le protocole 30 (#226). */
export interface CeoChatToolsOptions {
  routineProposals?: boolean;
  /** `propose_recruitment` : site en protocole 31 et profils recrutables transmis (#301). */
  recruitmentProposals?: boolean;
}

const timePart = (label: string) =>
  z
    .object({
      hour: z.number().describe("Heure, entier de 0 à 23"),
      minute: z.number().describe("Minute, entier de 0 à 59"),
    })
    .describe(label);

export function createCeoChatTools(
  context: CeoChatContext,
  hooks: CeoChatHooks,
  options: CeoChatToolsOptions = {},
) {
  const base = [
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
  return [
    ...base,
    ...(options.routineProposals === true ? [proposeRoutineTool(hooks)] : []),
    ...(options.recruitmentProposals === true ? [proposeRecruitmentTool(hooks)] : []),
  ];
}

function proposeRecruitmentTool(hooks: CeoChatHooks) {
  return tool(
    "propose_recruitment",
    "Propose à l'utilisateur de recruter un profil dans un bureau. Ne crée rien. Une seule proposition par réponse, toutes sortes confondues ; refusée si le profil n'est pas recrutable ou si le bureau est inconnu ou plein.",
    {
      profileId: z.string().describe("profileId exact d'un des recruitableProfiles"),
      officeId: z.string().describe("Bureau avec une place libre"),
      reason: z.string().describe("Pourquoi ce renfort, en une ou deux phrases"),
    },
    async (args) => {
      const verdict = hooks.proposeRecruitment(args);
      return verdict.accepted
        ? json({ ok: true, message: "Proposition transmise à l'utilisateur." })
        : refusal(`Proposition refusée : ${verdict.message}`);
    },
  );
}

function proposeRoutineTool(hooks: CeoChatHooks) {
  return tool(
    "propose_routine",
    "Propose à l'utilisateur de créer une routine (tâche récurrente) pour un agent de l'équipe. Ne crée rien : l'utilisateur confirme d'un clic. Une seule proposition par réponse, routine ou tâche confondues ; refusée si l'agent, son bureau ou le planning sont invalides. Le planning est en heure locale de l'utilisateur (le fuseau est ajouté automatiquement).",
    {
      title: z.string().describe("Titre court de la routine"),
      description: z.string().optional().describe("Consigne de chaque exécution (facultative)"),
      officeId: z.string().describe("Bureau de l'agent choisi"),
      agentId: z.string().describe("agentId exact d'un membre de l'équipe"),
      schedule: z
        .object({
          kind: z.enum(["daily", "weekly", "monthly"]),
          time: timePart("Heure d'exécution, heure locale de l'utilisateur"),
          days: z
            .array(z.number())
            .optional()
            .describe("weekly : jours de 0 (dimanche) à 6 (samedi), au moins un"),
          dayOfMonth: z.number().optional().describe("monthly : jour du mois, de 1 à 31"),
        })
        .describe("Planning récurrent"),
      reason: z.string().describe("Pourquoi cet agent et ce rythme, en une ou deux phrases"),
    },
    async (args) => {
      const verdict = hooks.proposeRoutine(args);
      return verdict.accepted
        ? json({ ok: true, message: "Proposition transmise à l'utilisateur." })
        : refusal(`Proposition refusée : ${verdict.message}`);
    },
  );
}

/** Serveur MCP en processus du CEO : les quatre outils ci-dessus, plus `propose_routine` dès le protocole 30. */
export function createCeoChatServer(
  context: CeoChatContext,
  hooks: CeoChatHooks,
  options: CeoChatToolsOptions = {},
) {
  return createSdkMcpServer({
    name: CEO_CHAT_SERVER_NAME,
    tools: createCeoChatTools(context, hooks, options),
  });
}
