/**
 * Tests de types des niveaux par connecteur d'un agent (#207, protocole v21) :
 * `task.assign.agent.connectorLevels` (identifiant de connecteur → `ConnectorLevel`), facultatif,
 * version d'introduction négociée et vocabulaire du shared kernel. Vérifiés par le compilateur
 * (`pnpm --filter @open-space/shared test`, qui lance `tsc --noEmit`). Un `@ts-expect-error`
 * inutile est lui-même une erreur : chaque forme interdite doit bien être refusée. Ce fichier n'est
 * exporté par aucun point d'entrée.
 */
import { CONNECTOR_LEVELS, type Agent, type ConnectorLevel, type ConnectorLevels } from "../domain";
import type {
  CONNECTOR_LEVELS_PROTOCOL_VERSION,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  TOOL_PROBE_PROTOCOL_VERSION,
  CONNECTOR_NEVER_MESSAGE,
  MAX_COMPANY_TOOLS,
  MAX_CONNECTOR_LEVELS,
} from "../domain";
import type {
  AgentSessionConfig,
  AppCommand,
  AppCommandType,
  BridgeEventType,
  CONNECTOR_LEVELS_PROTOCOL_VERSION as CONTRACT_CONNECTOR_LEVELS_PROTOCOL_VERSION,
} from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type TaskAssign = Extract<AppCommand, { type: "task.assign" }>;

export type ConnectorLevelsContractTypeTests = [
  // Protocole v21 ou plus : ajout pur, négocié ; la plage reste ouverte aux pairs v12 à v20.
  Expect<
    Equal<
      Exclude<
        typeof PROTOCOL_VERSION,
        1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20
      >,
      typeof PROTOCOL_VERSION
    >
  >,
  Expect<Equal<typeof MIN_PROTOCOL_VERSION, 12>>,
  Expect<Equal<typeof CONNECTOR_LEVELS_PROTOCOL_VERSION, 21>>,
  Expect<Equal<typeof CONTRACT_CONNECTOR_LEVELS_PROTOCOL_VERSION, 21>>,
  Expect<Equal<typeof TOOL_PROBE_PROTOCOL_VERSION, 20>>,
  // Langage ubiquitaire : les trois niveaux de la fiche (Jamais, Demander, Automatique).
  Expect<Equal<ConnectorLevel, "never" | "ask" | "auto">>,
  Expect<Equal<(typeof CONNECTOR_LEVELS)[number], ConnectorLevel>>,
  // Borne commune avec `task.assign.tools` : jamais plus de niveaux que d'outils d'une entreprise.
  Expect<Equal<typeof MAX_CONNECTOR_LEVELS, typeof MAX_COMPANY_TOOLS>>,
  Expect<Equal<typeof CONNECTOR_NEVER_MESSAGE, string>>,
  // Identifiant de connecteur → niveau ; un connecteur absent garde le défaut.
  Expect<Equal<ConnectorLevels[string], ConnectorLevel | undefined>>,
  // Champ facultatif du profil et de la configuration de session : absent = comportement d'avant
  // v21 (outils de connecteur gouvernés par `allowedTools` et `toolApproval`).
  Expect<Equal<Agent["connectorLevels"], ConnectorLevels | undefined>>,
  Expect<Equal<AgentSessionConfig["connectorLevels"], ConnectorLevels | undefined>>,
  // Porté par la configuration de l'agent, pas par `task.assign` lui-même ni par les références
  // d'outils (une référence reste la forme publiée du catalogue, sans réglage d'agent).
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
      // #212 (v23) : contexte d'organisation (facultatif).
      | "organisation"
    >
  >,
  // Aucun message nouveau : les refus passent par la garde (`agent.tool_use` / `agent.tool_result`),
  // les demandes par la `permission.request` existante.
  Expect<Equal<Extract<AppCommandType, `connector.${string}`>, never>>,
  Expect<Equal<Extract<BridgeEventType, `connector.${string}`>, never>>,
];

const agent: AgentSessionConfig = {
  id: "a1",
  name: "Dev",
  systemPrompt: "",
  allowedTools: ["Read"],
  requestableTools: ["WebFetch"],
  toolApproval: "ask_always",
  model: "",
};

export const connectorLevelsContractValues = {
  // Site v21 vers un bridge v21 : Jira automatique, GitHub jamais, le reste par défaut.
  levels: {
    type: "task.assign",
    taskId: "t1",
    attemptId: "a1",
    agent: { ...agent, connectorLevels: { atlassian: "auto", github: "never" } },
    workingDirectory: "projet",
    prompt: "Lis le ticket.",
    tools: [
      {
        kind: "connector",
        id: "atlassian",
        name: "Jira",
        transport: "http",
        url: "https://mcp.atlassian.com/v1/sse",
      },
    ],
  } satisfies AppCommand,
  // Objet vide : tous les connecteurs au défaut (lecture seule annotée automatique, reste demandé).
  defaults: {
    type: "task.assign",
    taskId: "t1",
    attemptId: "a1",
    agent: { ...agent, connectorLevels: {} },
    workingDirectory: "projet",
    prompt: "Lis le ticket.",
  } satisfies AppCommand,
  // Site ≤ v20, ou bridge ≤ v20 : champ absent, comportement inchangé.
  legacy: {
    type: "task.assign",
    taskId: "t1",
    attemptId: "a1",
    agent,
    workingDirectory: "projet",
    prompt: "Lis le ticket.",
  } satisfies AppCommand,
  levelsInOrder: CONNECTOR_LEVELS,
};

export const unknownLevel: AgentSessionConfig = {
  ...agent,
  // @ts-expect-error niveau hors du langage ubiquitaire (« toujours » est `auto`)
  connectorLevels: { atlassian: "always" },
};

export const levelList: AgentSessionConfig = {
  ...agent,
  // @ts-expect-error un objet identifiant → niveau, jamais une liste
  connectorLevels: ["atlassian"],
};

export const toolLevel: AgentSessionConfig = {
  ...agent,
  // @ts-expect-error un niveau par connecteur, pas un niveau global
  connectorLevels: "auto",
};
