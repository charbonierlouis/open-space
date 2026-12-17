/**
 * Tests de types des skills de l'espace de travail (#209, protocole v22) :
 * `task.assign.agent.skillLevels` (nom de skill → `SkillLevel`), facultatif, version
 * d'introduction négociée, vocabulaire du shared kernel et réponse « Toujours autoriser » inchangée.
 * Vérifiés par le compilateur (`pnpm --filter @open-space/shared test`, qui lance `tsc --noEmit`).
 * Un `@ts-expect-error` inutile est lui-même une erreur : chaque forme interdite doit bien être
 * refusée. Ce fichier n'est exporté par aucun point d'entrée.
 */
import {
  SKILL_LEVELS,
  type Agent,
  type ConnectorLevel,
  type SkillLevel,
  type SkillLevels,
} from "../domain";
import type {
  CONNECTOR_LEVELS_PROTOCOL_VERSION,
  MAX_SKILL_LEVELS,
  MAX_SKILL_NAME_LENGTH,
  MIN_PROTOCOL_VERSION,
  SKILL_LEVELS_PROTOCOL_VERSION,
  SKILL_NEVER_MESSAGE,
  SKILL_TOOL_NAME,
  WORKSPACE_SKILLS_PLUGIN_NAME,
  skillLevelOf,
  skillNameOfToolInput,
} from "../domain";
import type {
  AgentSessionConfig,
  AppCommand,
  AppCommandType,
  BridgeEventType,
  SKILL_LEVELS_PROTOCOL_VERSION as CONTRACT_SKILL_LEVELS_PROTOCOL_VERSION,
} from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type TaskAssign = Extract<AppCommand, { type: "task.assign" }>;
type PermissionResponse = Extract<AppCommand, { type: "permission.response" }>;

export type SkillLevelsContractTypeTests = [
  // Protocole v22 : ajout pur, négocié ; la plage reste ouverte aux pairs v12 à v21. La version
  // courante est épinglée par le contrat du dernier changement (`agent-actions.typetest.ts`, v23).
  Expect<Equal<typeof MIN_PROTOCOL_VERSION, 12>>,
  Expect<Equal<typeof SKILL_LEVELS_PROTOCOL_VERSION, 22>>,
  Expect<Equal<typeof CONTRACT_SKILL_LEVELS_PROTOCOL_VERSION, 22>>,
  Expect<Equal<typeof CONNECTOR_LEVELS_PROTOCOL_VERSION, 21>>,
  // Langage ubiquitaire : mêmes trois niveaux que la fiche (Jamais, Demander, Automatique).
  Expect<Equal<SkillLevel, "never" | "ask" | "auto">>,
  Expect<Equal<SkillLevel, ConnectorLevel>>,
  Expect<Equal<(typeof SKILL_LEVELS)[number], SkillLevel>>,
  Expect<Equal<typeof MAX_SKILL_LEVELS, 64>>,
  Expect<Equal<typeof MAX_SKILL_NAME_LENGTH, 64>>,
  Expect<Equal<typeof SKILL_NEVER_MESSAGE, string>>,
  // Outil du SDK et plugin synthétique qui porte les skills de l'espace de travail.
  Expect<Equal<typeof SKILL_TOOL_NAME, "Skill">>,
  Expect<Equal<typeof WORKSPACE_SKILLS_PLUGIN_NAME, "open-space-workspace">>,
  // Nom de skill → niveau ; une skill absente est demandée.
  Expect<Equal<SkillLevels[string], SkillLevel | undefined>>,
  Expect<Equal<ReturnType<typeof skillLevelOf>, SkillLevel>>,
  // Lecture d'une entrée NON fiable de l'outil `Skill`.
  Expect<Equal<Parameters<typeof skillNameOfToolInput>, [input: unknown]>>,
  Expect<Equal<ReturnType<typeof skillNameOfToolInput>, string | undefined>>,
  // Champ facultatif du profil et de la configuration de session : absent = chaque appel demandé.
  Expect<Equal<Agent["skillLevels"], SkillLevels | undefined>>,
  Expect<Equal<AgentSessionConfig["skillLevels"], SkillLevels | undefined>>,
  // Porté par la configuration de l'agent : `task.assign` lui-même ne change pas en v22 (la
  // découverte des skills est locale au bridge) ; `organisation` vient de la v23 (#212).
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
  // « Toujours autoriser » d'une skill : la réponse existante, sans champ nouveau.
  Expect<
    Equal<
      keyof Extract<PermissionResponse, { allow: true }>,
      "type" | "requestId" | "allow" | "message" | "alwaysAllow"
    >
  >,
  // Aucun message nouveau : le site ne reçoit pas la liste des skills (fiche = skills réglées).
  Expect<Equal<Extract<AppCommandType, `skill${string}`>, never>>,
  Expect<Equal<Extract<BridgeEventType, `skill${string}`>, never>>,
];

const agent: AgentSessionConfig = {
  id: "a1",
  name: "Dev",
  systemPrompt: "",
  allowedTools: ["Read"],
  requestableTools: [],
  toolApproval: "ask_always",
  model: "",
};

export const skillLevelsContractValues = {
  // Site v22 vers un bridge v22 : analyse Jira automatique, publication jamais, le reste demandé.
  levels: {
    type: "task.assign",
    taskId: "t1",
    attemptId: "a1",
    agent: {
      ...agent,
      connectorLevels: {},
      skillLevels: { "jira-ticket-analysis": "auto", publish: "never" },
    },
    workingDirectory: "frontend",
    prompt: "Lance /jira-ticket-analysis sur TS-4331.",
  } satisfies AppCommand,
  // Site ≤ v21, ou bridge ≤ v21 : champ absent, chaque appel de `Skill` demandé.
  legacy: {
    type: "task.assign",
    taskId: "t1",
    attemptId: "a1",
    agent,
    workingDirectory: "frontend",
    prompt: "Lance /jira-ticket-analysis sur TS-4331.",
  } satisfies AppCommand,
  // « Toujours autoriser » sur un appel `Skill` : même réponse qu'en v21.
  always: {
    type: "permission.response",
    requestId: "r1",
    allow: true,
    alwaysAllow: true,
  } satisfies AppCommand,
  levelsInOrder: SKILL_LEVELS,
};

export const unknownSkillLevel: AgentSessionConfig = {
  ...agent,
  // @ts-expect-error niveau hors du langage ubiquitaire (« toujours » est `auto`)
  skillLevels: { "jira-ticket-analysis": "always" },
};

export const skillList: AgentSessionConfig = {
  ...agent,
  // @ts-expect-error un objet nom de skill → niveau, jamais une liste
  skillLevels: ["jira-ticket-analysis"],
};

export const globalSkillLevel: AgentSessionConfig = {
  ...agent,
  // @ts-expect-error un niveau par skill, pas un niveau global
  skillLevels: "auto",
};
