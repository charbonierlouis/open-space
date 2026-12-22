import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import {
  CREATE_TASK_TOOL,
  CREATE_WORKFLOW_TOOL,
  LIST_TEAM_TOOL,
  LIST_WORKFLOWS_TOOL,
  MAX_AGENT_TASK_DESCRIPTION_LENGTH,
  MAX_ORGANISATION_FIELD_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  MAX_WORKFLOW_STEPS,
  ORGANISATION_MCP_SERVER_NAME,
  START_WORKFLOW_TOOL,
  organisationTools,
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

export const LIST_WORKFLOWS_DESCRIPTION =
  "Lecture seule : liste les workflows de l'entreprise (identifiant, nom, description, étapes, agents), ceux que tu as créés pendant cette tâche, le nombre de workflows que tu peux encore créer et lancer depuis cette tâche, et le format d'un workflow. Appelle-le avant create_workflow ou start_workflow. Ne modifie rien.";

export const CREATE_WORKFLOW_DESCRIPTION = `Crée directement un workflow de l'entreprise (suite d'étapes confiées à des agents), sans validation de l'utilisateur, qui pourra le modifier ensuite. Fournis un brouillon complet : name, description, startStepId, maxLoops (1 à 10, 3 par défaut) et steps (1 à ${MAX_WORKFLOW_STEPS} étapes). Chaque étape a id, type (« work » ou « check »), title, instructions et agentId (un agent de list_team) ; « work » a une suite next, « check » (verdict) a onOk et onKo. Une suite est { kind: "end" } ou { kind: "step", stepId }. Toute boucle doit passer par une étape « check ». Appelle list_workflows pour le détail du format. Nombre de créations limité par tâche. Un brouillon refusé n'est pas créé : le résultat donne le motif, corrige et rappelle l'outil. Le résultat donne l'identifiant du workflow créé.`;

export const START_WORKFLOW_DESCRIPTION =
  "Lance un workflow de l'entreprise (workflowId, voir list_workflows ou create_workflow) sur une tâche que tu as créée toi-même depuis cette tâche avec create_task (taskId), dans la Boîte à idées ou À faire et pas déjà dans un workflow. Jamais sur ta tâche en cours ni sur une autre. La tâche passe « En cours » chez l'agent de la première étape. Nombre de lancements limité par tâche. Le résultat donne l'exécution lancée, ou la raison du refus.";

/** Ajouté à la description de create_task quand les workflows sont ouverts (#213). */
export const CREATE_TASK_WORKFLOW_NOTE =
  " Avec workflowId (voir list_workflows), la tâche est créée puis lancée dans ce workflow en une seule fois (tout ou rien) : ne fournis alors ni agentId ni officeId, elle part « En cours » chez l'agent de la première étape ; cela consomme une création de tâche et un lancement.";

export const CREATE_TASK_DESCRIPTION = `Crée directement une tâche dans l'organisation, sans validation de l'utilisateur. Avec agentId (voir list_team), la tâche est confiée à cet agent (statut « À faire », dans son bureau) et part dès qu'il est libre ; sans agentId, elle va dans la Boîte à idées du bureau indiqué (officeId), sinon de celui de ta tâche. Le titre fait au plus ${MAX_TASK_TITLE_LENGTH} caractères. Nombre de créations limité par tâche : ne crée que ce qui est utile, une tâche à la fois. Le résultat donne l'identifiant de la tâche créée, ou la raison du refus.`;

/**
 * Gestionnaires des outils : transmettent l'entrée BRUTE au cœur (qui la valide). Un refus revient
 * à l'agent comme erreur d'outil, qu'il peut corriger ; une exception n'expose ni trace ni cause.
 */
export function organisationToolHandlers(callbacks: OrganisationCallbacks): {
  listTeam: () => Promise<CallToolResult>;
  createTask: (args: unknown) => Promise<CallToolResult>;
  listWorkflows: () => Promise<CallToolResult>;
  createWorkflow: (args: unknown) => Promise<CallToolResult>;
  startWorkflow: (args: unknown) => Promise<CallToolResult>;
} {
  const unavailable = () => text("Les workflows ne sont pas ouverts à cette tâche.", true);
  return {
    listWorkflows: async () => {
      if (!callbacks.workflows) return unavailable();
      try {
        return render(callbacks.workflows.listWorkflows());
      } catch {
        return text("Les workflows n'ont pas pu être lus.", true);
      }
    },
    createWorkflow: async (args) => {
      if (!callbacks.workflows) return unavailable();
      try {
        return render(await callbacks.workflows.createWorkflow(args));
      } catch {
        return text("Le workflow n'a pas pu être créé.", true);
      }
    },
    startWorkflow: async (args) => {
      if (!callbacks.workflows) return unavailable();
      try {
        return render(await callbacks.workflows.startWorkflow(args));
      } catch {
        return text("Le workflow n'a pas pu être lancé.", true);
      }
    },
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

const continuation = z
  .object({
    kind: z.enum(["end", "step"]).describe("« end » pour terminer, « step » pour continuer"),
    stepId: z.string().optional().describe("Identifiant de l'étape suivante (avec kind « step »)"),
  })
  .describe("Suite d'une étape");

const workflowStep = z.object({
  id: z.string().describe("Identifiant de l'étape, propre au workflow"),
  type: z.enum(["work", "check"]).describe("« work » : travail ; « check » : contrôle (verdict)"),
  title: z.string().describe("Titre court de l'étape"),
  instructions: z.string().describe("Consignes précises de l'étape"),
  agentId: z.string().describe("Agent de l'étape (list_team)"),
  next: continuation.optional().describe("Suite d'une étape « work »"),
  onOk: continuation.optional().describe("Suite d'une étape « check » si le verdict est bon"),
  onKo: continuation
    .optional()
    .describe("Suite d'une étape « check » si le verdict est à corriger"),
});

/**
 * Serveur MCP en processus (`open_space_organisation`) : `list_team` (lecture du contexte) et
 * `create_task`, plus `list_workflows`, `create_workflow` et `start_workflow` si la session a reçu
 * les workflows (#213, `organisationTools`). Les schémas ne sont qu'une aide pour l'agent : la
 * validation (non fiable) est refaite par le cœur.
 */
export function createOrganisationServer(callbacks: OrganisationCallbacks) {
  const handlers = organisationToolHandlers(callbacks);
  const withWorkflows = callbacks.workflows !== undefined;
  const definitions = {
    [LIST_TEAM_TOOL]: () =>
      tool(LIST_TEAM_TOOL, LIST_TEAM_DESCRIPTION, {}, () => handlers.listTeam(), {
        annotations: { readOnlyHint: true },
      }),
    [CREATE_TASK_TOOL]: () =>
      tool(
        CREATE_TASK_TOOL,
        CREATE_TASK_DESCRIPTION + (withWorkflows ? CREATE_TASK_WORKFLOW_NOTE : ""),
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
            .describe("Bureau de la Boîte à idées si aucun agent n'est choisi (list_team)"),
          ...(withWorkflows
            ? {
                workflowId: z
                  .string()
                  .max(MAX_ORGANISATION_FIELD_LENGTH)
                  .optional()
                  .describe(
                    "Workflow dans lequel lancer la tâche dès sa création (list_workflows) ; exclut agentId et officeId",
                  ),
              }
            : {}),
        },
        (args) => handlers.createTask(args),
      ),
    [LIST_WORKFLOWS_TOOL]: () =>
      tool(LIST_WORKFLOWS_TOOL, LIST_WORKFLOWS_DESCRIPTION, {}, () => handlers.listWorkflows(), {
        annotations: { readOnlyHint: true },
      }),
    [CREATE_WORKFLOW_TOOL]: () =>
      tool(
        CREATE_WORKFLOW_TOOL,
        CREATE_WORKFLOW_DESCRIPTION,
        {
          name: z.string().describe("Nom du workflow"),
          description: z.string().optional().describe("Description du workflow"),
          startStepId: z.string().describe("Identifiant de la première étape"),
          maxLoops: z
            .number()
            .optional()
            .describe("Nombre maximal de tours de la boucle de correction (1 à 10, 3 par défaut)"),
          steps: z.array(workflowStep).describe(`Les étapes (1 à ${MAX_WORKFLOW_STEPS})`),
        },
        (args) => handlers.createWorkflow(args),
      ),
    [START_WORKFLOW_TOOL]: () =>
      tool(
        START_WORKFLOW_TOOL,
        START_WORKFLOW_DESCRIPTION,
        {
          workflowId: z.string().describe("Identifiant du workflow (list_workflows)"),
          taskId: z.string().describe("Identifiant d'une tâche que tu as créée (create_task)"),
        },
        (args) => handlers.startWorkflow(args),
      ),
  } as const;
  return createSdkMcpServer({
    name: ORGANISATION_MCP_SERVER_NAME,
    tools: organisationTools({ workflows: withWorkflows }).map((name) =>
      definitions[name as keyof typeof definitions](),
    ),
  });
}
