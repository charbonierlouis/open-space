/**
 * Tests de types des outils permis d'un agent (#69, protocole v18) : liste fermée des outils que
 * l'agent peut demander (`requestableTools`), capacités d'agent et règle « capacité → outils » du
 * shared kernel, bornes et message de refus communs au web et au bridge. Vérifiés par le
 * compilateur (`pnpm --filter @open-space/shared test`, qui lance `tsc --noEmit`). Un
 * `@ts-expect-error` inutile est lui-même une erreur : chaque forme interdite doit bien être
 * refusée. Ce fichier n'est exporté par aucun point d'entrée.
 */
import {
  AGENT_CAPABILITIES,
  CAPABILITY_TOOLS,
  FORBIDDEN_TOOL_MESSAGE,
  MAX_AGENT_TOOL_NAME_LENGTH,
  MAX_REQUESTABLE_TOOLS,
  type Agent,
  type AgentCapability,
} from "../domain";
import type {
  CEO_CHAT_PROTOCOL_VERSION,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  REQUESTABLE_TOOLS_PROTOCOL_VERSION,
} from "../domain";
import type {
  AgentSessionConfig,
  AppCommand,
  BridgeEventType,
  REQUESTABLE_TOOLS_PROTOCOL_VERSION as CONTRACT_REQUESTABLE_TOOLS_PROTOCOL_VERSION,
} from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

/** Outils d'une capacité. */
type ToolsOf<C extends AgentCapability> = (typeof CAPABILITY_TOOLS)[C][number];
/** Tous les outils couverts par une capacité. */
type CapabilityTool = ToolsOf<AgentCapability>;

export type RequestableToolsContractTypeTests = [
  // Protocole v18 ou plus : ajout pur, négocié ; la plage reste ouverte aux pairs v12 à v17.
  Expect<
    Equal<
      Exclude<
        typeof PROTOCOL_VERSION,
        1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17
      >,
      typeof PROTOCOL_VERSION
    >
  >,
  Expect<Equal<typeof MIN_PROTOCOL_VERSION, 12>>,
  Expect<Equal<typeof REQUESTABLE_TOOLS_PROTOCOL_VERSION, 18>>,
  Expect<Equal<typeof CONTRACT_REQUESTABLE_TOOLS_PROTOCOL_VERSION, 18>>,
  Expect<Equal<typeof CEO_CHAT_PROTOCOL_VERSION, 17>>,
  // Aucun message nouveau : un refus d'outil interdit passe par les `agent.tool_use` /
  // `agent.tool_result` existants (jamais par `permission.request`). `agent.action` vient de la
  // v23 (#212, actions d'organisation), sans rapport avec les outils interdits.
  Expect<
    Equal<
      Exclude<Extract<BridgeEventType, `agent.${string}`>, "agent.action">,
      "agent.status" | "agent.tool_use" | "agent.tool_result" | "agent.message"
    >
  >,
  // Champ facultatif du profil et de la configuration de session : absent = comportement d'avant
  // v18 (tout outil hors des outils auto-approuvés est soumis à l'utilisateur).
  Expect<Equal<Agent["requestableTools"], string[] | undefined>>,
  Expect<Equal<AgentSessionConfig["requestableTools"], string[] | undefined>>,
  Expect<
    Equal<
      keyof AgentSessionConfig,
      | "id"
      | "name"
      | "systemPrompt"
      | "allowedTools"
      | "requestableTools"
      | "connectorLevels"
      | "skillLevels"
      | "toolApproval"
      | "model"
    >
  >,
  // Capacités d'agent : vocabulaire du profil (#13), partagé par le web et le bridge.
  Expect<Equal<AgentCapability, "read" | "edit" | "web" | "commands">>,
  Expect<Equal<(typeof AGENT_CAPABILITIES)[number], AgentCapability>>,
  Expect<Equal<keyof typeof CAPABILITY_TOOLS, AgentCapability>>,
  // Règle « capacité → outils » : chaque famille couvre ses outils actuels et leurs anciens noms.
  Expect<Equal<ToolsOf<"read">, "Read" | "Glob" | "Grep" | "LS">>,
  Expect<Equal<ToolsOf<"edit">, "Edit" | "Write" | "MultiEdit" | "NotebookEdit">>,
  Expect<Equal<ToolsOf<"web">, "WebFetch" | "WebSearch">>,
  Expect<
    Equal<
      ToolsOf<"commands">,
      "Bash" | "PowerShell" | "Monitor" | "TaskStop" | "BashOutput" | "KillShell"
    >
  >,
  // Familles disjointes : décocher une capacité retire tous ses outils, sans exception.
  Expect<Equal<Extract<ToolsOf<"read">, ToolsOf<"edit" | "web" | "commands">>, never>>,
  Expect<Equal<Extract<ToolsOf<"edit">, ToolsOf<"web" | "commands">>, never>>,
  Expect<Equal<Extract<ToolsOf<"web">, ToolsOf<"commands">>, never>>,
  // Fermé par défaut : les outils MCP (connecteurs, plugins, navigateur, outils internes) sont
  // gouvernés par `task.assign.tools`, jamais par une capacité ; les outils interactifs, de
  // planification ou de déclenchement à distance n'appartiennent à aucune capacité.
  Expect<Equal<Extract<CapabilityTool, `mcp__${string}`>, never>>,
  Expect<
    Equal<
      Extract<
        CapabilityTool,
        | "AskUserQuestion"
        | "ExitPlanMode"
        | "RemoteTrigger"
        | "CronCreate"
        | "ScheduleWakeup"
        | "Agent"
      >,
      never
    >
  >,
  // Bornes et message de refus communs (le web les respecte, le bridge les vérifie).
  Expect<Equal<typeof MAX_REQUESTABLE_TOOLS, 64>>,
  Expect<Equal<typeof MAX_AGENT_TOOL_NAME_LENGTH, 128>>,
  Expect<Equal<typeof FORBIDDEN_TOOL_MESSAGE, string>>,
];

const agent = {
  id: "a1",
  name: "Relecteur",
  systemPrompt: "",
  allowedTools: ["Read", "Glob", "Grep", "LS"],
  toolApproval: "auto_read_only",
  model: "",
} as const;

export const requestableToolsContractValues = {
  // Site v18 : agent en lecture seule, rien d'autre ne peut être demandé.
  readOnly: {
    type: "task.assign",
    taskId: "t1",
    attemptId: "a1",
    agent: { ...agent, allowedTools: [...agent.allowedTools], requestableTools: [] },
    workingDirectory: "projet",
    prompt: "Relis le module.",
  } satisfies AppCommand,
  // Capacités « modifier » et « commandes » : demandées avant chaque usage.
  askBeforeEditing: {
    type: "task.assign",
    taskId: "t1",
    attemptId: "a1",
    agent: {
      ...agent,
      allowedTools: [...agent.allowedTools],
      toolApproval: "ask_always",
      requestableTools: [...CAPABILITY_TOOLS.edit, ...CAPABILITY_TOOLS.commands],
    },
    workingDirectory: "projet",
    prompt: "Corrige le test.",
  } satisfies AppCommand,
  // Site ≤ v17 (ou bridge ≤ v17) : champ absent, comportement inchangé.
  legacy: {
    type: "task.assign",
    taskId: "t1",
    attemptId: "a1",
    agent: { ...agent, allowedTools: [...agent.allowedTools] },
    workingDirectory: "projet",
    prompt: "Relis le module.",
  } satisfies AppCommand,
  capabilities: AGENT_CAPABILITIES,
  limits: [MAX_REQUESTABLE_TOOLS, MAX_AGENT_TOOL_NAME_LENGTH, FORBIDDEN_TOOL_MESSAGE],
};

export const singleTool: AgentSessionConfig = {
  ...agent,
  allowedTools: [],
  // @ts-expect-error une liste de noms d'outils, jamais un nom seul ni une règle
  requestableTools: "Bash",
};

export const unknownCapability: AgentCapability[] = [
  "read",
  // @ts-expect-error capacité hors du langage ubiquitaire
  "admin",
];
