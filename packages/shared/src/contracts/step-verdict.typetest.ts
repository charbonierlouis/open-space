/**
 * Tests de types du contrat du verdict d'étape (#72). Vérifiés par le compilateur
 * (`pnpm --filter @open-space/shared test`, qui lance `tsc --noEmit`). Un `@ts-expect-error`
 * inutile est lui-même une erreur : chaque forme interdite doit bien être refusée. Ce fichier n'est
 * exporté par aucun point d'entrée.
 */
import {
  DEFAULT_STEP_KIND,
  MAX_STEP_VERDICT_COMMENT_LENGTH,
  MISSING_VERDICT_COMMENT,
  PROTOCOL_VERSION,
  STEP_KINDS,
  STEP_OUTCOMES,
  type StepKind,
  type StepOutcome,
  type StepVerdict,
} from "../domain";
import type { AppCommand, BridgeEvent, TaskCompletedEvent } from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type TaskAssign = Extract<AppCommand, { type: "task.assign" }>;

export type StepVerdictContractTypeTests = [
  // Protocole v7 ou plus : l'app qui confie une étape de contrôle exige un bridge qui rend le verdict.
  Expect<Equal<Exclude<typeof PROTOCOL_VERSION, 1 | 2 | 3 | 4 | 5 | 6>, typeof PROTOCOL_VERSION>>,
  // Même vocabulaire que les étapes d'un workflow côté web (`WorkflowStep["type"]`).
  Expect<Equal<StepKind, "work" | "check">>,
  Expect<Equal<StepOutcome, "ok" | "ko">>,
  Expect<Equal<(typeof STEP_KINDS)[number], StepKind>>,
  Expect<Equal<(typeof STEP_OUTCOMES)[number], StepOutcome>>,
  Expect<Equal<typeof DEFAULT_STEP_KIND, "work">>,
  Expect<Equal<StepVerdict["outcome"], StepOutcome>>,
  Expect<Equal<keyof StepVerdict, "outcome" | "comment" | "missing">>,
  // `stepKind` facultatif (absent = `work`) : les affectations hors workflow restent inchangées.
  Expect<Equal<TaskAssign["stepKind"], StepKind | undefined>>,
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
      // #117 : outils effectifs de l'agent (facultatif).
      | "tools"
      // #120 : politique du navigateur (facultative).
      | "browser"
      // #212 (v23) : contexte d'organisation (facultatif).
      | "organisation"
    >
  >,
  Expect<Equal<TaskCompletedEvent["verdict"], StepVerdict | undefined>>,
  Expect<
    Equal<
      keyof TaskCompletedEvent,
      | "type"
      | "taskId"
      | "agentId"
      | "attemptId"
      | "result"
      | "truncated"
      | "usage"
      | "verdict"
      // #124 : livrables de la tentative (facultatifs).
      | "deliverables"
      | "deliverablesTruncated"
    >
  >,
];

const usage = {
  inputTokens: 1,
  outputTokens: 1,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0,
  durationMs: 1,
  numTurns: 1,
};

const agent = {
  id: "a-review",
  name: "Relecteur",
  systemPrompt: "",
  allowedTools: ["Read"],
  toolApproval: "auto_read_only",
  model: "",
} as const;

export const stepVerdictContractValues = {
  workAssign: {
    type: "task.assign",
    taskId: "t-1",
    attemptId: "at-1",
    agent: { ...agent, allowedTools: ["Read"] },
    workingDirectory: "boutique",
    prompt: "Écrire",
  } satisfies AppCommand,
  checkAssign: {
    type: "task.assign",
    taskId: "t-1",
    attemptId: "at-2",
    agent: { ...agent, allowedTools: ["Read"] },
    workingDirectory: "boutique",
    prompt: "Relire",
    stepKind: "check",
  } satisfies AppCommand,
  completedWork: {
    type: "task.completed",
    taskId: "t-1",
    agentId: "a-dev",
    attemptId: "at-1",
    result: "Fait.",
    truncated: false,
    usage,
  } satisfies BridgeEvent,
  completedOk: {
    type: "task.completed",
    taskId: "t-1",
    agentId: "a-review",
    attemptId: "at-2",
    result: "Relu.",
    truncated: false,
    usage,
    verdict: { outcome: "ok", comment: "Rien à redire.", missing: false },
  } satisfies BridgeEvent,
  koFromAgent: {
    outcome: "ko",
    comment: "Le test du panier manque.",
    missing: false,
  } satisfies StepVerdict,
  koMissing: {
    outcome: "ko",
    comment: MISSING_VERDICT_COMMENT,
    missing: true,
  } satisfies StepVerdict,
  bounds: [MAX_STEP_VERDICT_COMMENT_LENGTH] satisfies number[],
  kinds: STEP_KINDS satisfies readonly StepKind[],
  outcomes: STEP_OUTCOMES satisfies readonly StepOutcome[],
  defaultKind: DEFAULT_STEP_KIND satisfies StepKind,
  protocolVersion: PROTOCOL_VERSION satisfies number,
};

export const stepVerdictContractRejections: StepVerdict[] = [
  // @ts-expect-error un verdict manquant n'est jamais un OK (fail-safe)
  { outcome: "ok", comment: MISSING_VERDICT_COMMENT, missing: true },
  // @ts-expect-error le commentaire est obligatoire
  { outcome: "ko", missing: false },
  // @ts-expect-error l'origine du verdict (`missing`) est toujours explicite
  { outcome: "ok", comment: "Bien." },
  // @ts-expect-error seuls OK et KO existent
  { outcome: "partial", comment: "Presque.", missing: false },
  // @ts-expect-error pas de champ en français sur le fil
  { verdict: "ok", commentaire: "Bien.", missing: false },
];

export const stepKindRejections: StepKind[] = [
  // @ts-expect-error « review » désigne la relecture humaine (statut `review`), pas une étape
  "review",
];
