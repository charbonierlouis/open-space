/**
 * Tests de types des actions d'organisation d'un agent (#212, protocole v23) : contexte
 * d'organisation de `task.assign`, événement `agent.action` (diffusé), commande
 * `agent.action_result`, version d'introduction négociée et vocabulaire du shared kernel.
 * Vérifiés par le compilateur (`pnpm --filter @open-space/shared test`, qui lance `tsc --noEmit`).
 * Un `@ts-expect-error` inutile est lui-même une erreur : chaque forme interdite doit bien être
 * refusée. Ce fichier n'est exporté par aucun point d'entrée.
 */
import type {
  AGENT_ACTIONS_PROTOCOL_VERSION,
  AgentAction,
  AgentActionKind,
  AgentActionOutcome,
  AgentActionRefusalCode,
  AgentActionResult,
  AgentCreatedTaskStatus,
  AgentTaskCreated,
  AgentTaskCreation,
  CREATE_TASK_TOOL,
  Id,
  LIST_TEAM_TOOL,
  MIN_PROTOCOL_VERSION,
  ORGANISATION_MCP_SERVER_NAME,
  PROTOCOL_VERSION,
  SILENT_ORGANISATION_TOOLS,
  SKILL_LEVELS_PROTOCOL_VERSION,
} from "../domain";
import {
  APP_COMMAND_TYPES,
  BRIDGE_EVENT_TYPES,
  type AGENT_ACTIONS_PROTOCOL_VERSION as CONTRACT_AGENT_ACTIONS_PROTOCOL_VERSION,
  type AgentOrganisationContext,
  type AppCommand,
  type BridgeEvent,
  type OrganisationOffice,
  type OrganisationTeamMember,
} from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type TaskAssign = Extract<AppCommand, { type: "task.assign" }>;
type AgentActionEvent = Extract<BridgeEvent, { type: "agent.action" }>;
type AgentActionResultCommand = Extract<AppCommand, { type: "agent.action_result" }>;

export type AgentActionsContractTypeTests = [
  // Protocole v23 ou plus : ajout pur, négocié ; la plage reste ouverte aux pairs v12 à v22.
  Expect<
    Equal<
      Exclude<
        typeof PROTOCOL_VERSION,
        | 1
        | 2
        | 3
        | 4
        | 5
        | 6
        | 7
        | 8
        | 9
        | 10
        | 11
        | 12
        | 13
        | 14
        | 15
        | 16
        | 17
        | 18
        | 19
        | 20
        | 21
        | 22
      >,
      typeof PROTOCOL_VERSION
    >
  >,
  Expect<Equal<typeof MIN_PROTOCOL_VERSION, 12>>,
  Expect<Equal<typeof AGENT_ACTIONS_PROTOCOL_VERSION, 23>>,
  Expect<Equal<typeof CONTRACT_AGENT_ACTIONS_PROTOCOL_VERSION, 23>>,
  Expect<Equal<typeof SKILL_LEVELS_PROTOCOL_VERSION, 22>>,
  // Serveur interne réservé et noms complets des outils exécutés sans demande.
  Expect<Equal<typeof ORGANISATION_MCP_SERVER_NAME, "open_space_organisation">>,
  Expect<Equal<typeof LIST_TEAM_TOOL, "list_team">>,
  Expect<Equal<typeof CREATE_TASK_TOOL, "create_task">>,
  Expect<
    Extract<
      (typeof SILENT_ORGANISATION_TOOLS)[number],
      "mcp__open_space_organisation__list_team" | "mcp__open_space_organisation__create_task"
    > extends never
      ? false
      : true
  >,
  // `task.assign` : contexte d'organisation facultatif (absent = aucun outil d'organisation).
  Expect<
    Equal<
      keyof TaskAssign,
      | "type"
      | "taskId"
      | "attemptId"
      | "agent"
      | "workingDirectory"
      | "prompt"
      | "stepKind"
      | "tools"
      | "browser"
      | "organisation"
    >
  >,
  Expect<Equal<TaskAssign["organisation"], AgentOrganisationContext | undefined>>,
  Expect<
    Equal<
      Exclude<keyof AgentOrganisationContext, "workflows">,
      "offices" | "team" | "sourceDepth" | "remainingTaskCreations"
    >
  >,
  Expect<Equal<AgentOrganisationContext["offices"], OrganisationOffice[]>>,
  Expect<Equal<AgentOrganisationContext["team"], OrganisationTeamMember[]>>,
  Expect<Equal<keyof OrganisationOffice, "officeId" | "name">>,
  Expect<Equal<keyof OrganisationTeamMember, "agentId" | "name" | "role" | "officeId">>,
  // Langage ubiquitaire : la création de tâche (v23) est une sorte d'action, résultat de même sorte.
  Expect<Equal<Extract<AgentActionKind, "create_task">, "create_task">>,
  Expect<Equal<Extract<AgentAction, { kind: "create_task" }>, AgentTaskCreation>>,
  Expect<Equal<Extract<AgentActionResult, { kind: "create_task" }>, AgentTaskCreated>>,
  Expect<Equal<AgentAction["kind"], AgentActionResult["kind"]>>,
  Expect<
    Equal<
      Exclude<keyof AgentTaskCreation, "workflowId">,
      "kind" | "title" | "description" | "agentId" | "officeId"
    >
  >,
  Expect<Equal<AgentTaskCreation["agentId"], Id | undefined>>,
  Expect<Equal<AgentTaskCreation["officeId"], Id | undefined>>,
  Expect<
    Equal<
      Exclude<keyof AgentTaskCreated, "workflowRun">,
      "kind" | "taskId" | "taskStatus" | "officeId"
    >
  >,
  Expect<Equal<AgentCreatedTaskStatus, "todo" | "backlog">>,
  Expect<
    Equal<
      Extract<
        AgentActionRefusalCode,
        | "invalid_action"
        | "unknown_agent"
        | "unknown_office"
        | "depth_exceeded"
        | "budget_exhausted"
        | "source_inactive"
        | "unavailable"
      >,
      | "invalid_action"
      | "unknown_agent"
      | "unknown_office"
      | "depth_exceeded"
      | "budget_exhausted"
      | "source_inactive"
      | "unavailable"
    >
  >,
  Expect<Equal<AgentActionOutcome["status"], "done" | "refused">>,
  // Événement diffusé : tâche source, tentative, agent demandeur et action validée.
  Expect<
    Equal<
      keyof AgentActionEvent,
      "type" | "requestId" | "taskId" | "attemptId" | "agentId" | "action"
    >
  >,
  Expect<Equal<AgentActionEvent["action"], AgentAction>>,
  // Commande : l'identifiant de la demande et son issue, rien d'autre.
  Expect<Equal<keyof AgentActionResultCommand, "type" | "requestId" | "outcome">>,
  Expect<Equal<AgentActionResultCommand["outcome"], AgentActionOutcome>>,
];

export const agentActionsTypeLists = [
  APP_COMMAND_TYPES.includes("agent.action_result"),
  BRIDGE_EVENT_TYPES.includes("agent.action"),
];

const agent = {
  id: "a1",
  name: "Dev",
  systemPrompt: "",
  allowedTools: ["Read"],
  requestableTools: [],
  toolApproval: "ask_always",
  model: "",
} as const satisfies TaskAssign["agent"];

export const agentActionsContractValues = {
  // Site v23 vers un bridge v23 : équipe, bureaux, profondeur 0, budget entier.
  assign: {
    type: "task.assign",
    taskId: "t1",
    attemptId: "at1",
    agent: { ...agent, allowedTools: ["Read"], requestableTools: [] },
    workingDirectory: "frontend",
    prompt: "Découpe le ticket et répartis le travail.",
    organisation: {
      offices: [{ officeId: "o1", name: "Produit" }],
      team: [{ agentId: "a2", name: "Léa", role: "Développeuse", officeId: "o1" }],
      sourceDepth: 0,
      remainingTaskCreations: 5,
    },
  } satisfies AppCommand,
  // Demande diffusée : tâche confiée à un agent de l'équipe.
  action: {
    type: "agent.action",
    requestId: "r1",
    taskId: "t1",
    attemptId: "at1",
    agentId: "a1",
    action: { kind: "create_task", title: "Écrire les tests", agentId: "a2" },
  } satisfies BridgeEvent,
  // Demande sans agent : Backlog d'un bureau.
  backlog: {
    type: "agent.action",
    requestId: "r2",
    taskId: "t1",
    attemptId: "at1",
    agentId: "a1",
    action: { kind: "create_task", title: "Idée", description: "Plus tard", officeId: "o1" },
  } satisfies BridgeEvent,
  done: {
    type: "agent.action_result",
    requestId: "r1",
    outcome: {
      status: "done",
      result: { kind: "create_task", taskId: "t2", taskStatus: "todo", officeId: "o1" },
    },
  } satisfies AppCommand,
  refused: {
    type: "agent.action_result",
    requestId: "r2",
    outcome: { status: "refused", code: "budget_exhausted", message: "Budget épuisé." },
  } satisfies AppCommand,
};

export const inProgressCreated: AgentActionOutcome = {
  status: "done",
  // @ts-expect-error sans workflow lancé, une tâche créée par un agent n'est jamais déjà en cours
  result: { kind: "create_task", taskId: "t2", taskStatus: "in_progress", officeId: "o1" },
};

export const unknownRefusal: AgentActionOutcome = {
  status: "refused",
  // @ts-expect-error code hors du langage ubiquitaire (le délai est local au bridge)
  code: "timeout",
  message: "",
};

export const refusalWithResult: AgentActionOutcome = {
  status: "refused",
  code: "unknown_agent",
  message: "Agent inconnu.",
  // @ts-expect-error un refus ne porte pas de résultat
  result: { kind: "create_task", taskId: "t2", taskStatus: "todo", officeId: "o1" },
};

export const unknownKind: AgentAction = {
  // @ts-expect-error sorte d'action inconnue du langage ubiquitaire
  kind: "delete_task",
  title: "Lancer",
};

export const ceoContextAsOrganisation: AgentOrganisationContext = {
  offices: [{ officeId: "o1", name: "Produit" }],
  // @ts-expect-error un membre ne porte ni projet ni occupation (contrairement à `CeoTeamMember`)
  team: [{ agentId: "a2", name: "Léa", role: "Dev", officeId: "o1", busy: false }],
  sourceDepth: 0,
  remainingTaskCreations: 5,
};
