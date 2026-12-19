/**
 * Tests de types du contrat de la décision du CEO (#88). `packages/shared` n'a que des types et des
 * constantes : ces tests sont vérifiés par le compilateur (`pnpm --filter @open-space/shared test`,
 * qui lance `tsc --noEmit`). Un `@ts-expect-error` inutile est lui-même une erreur : chaque forme
 * interdite doit bien être refusée. Ce fichier n'est exporté par aucun point d'entrée.
 */
import {
  CEO_DECISION_KINDS,
  CEO_DECISION_TIMEOUT_MS,
  CEO_FAILURE_REASONS,
  CEO_REQUEST_ID_PATTERN,
  MAX_CEO_REASON_LENGTH,
  MAX_CEO_REFORMULATED_PROMPT_LENGTH,
  MAX_CEO_SUGGESTED_ROLE_LENGTH,
  PROTOCOL_VERSION,
  type CeoDecision,
  type CeoDecisionKind,
  type CeoFailureReason,
} from "../domain";
import {
  MAX_CEO_BRIEF_DESCRIPTION_LENGTH,
  MAX_CEO_BRIEF_FIELD_LENGTH,
  MAX_CEO_BRIEF_TITLE_LENGTH,
  MAX_CEO_TEAM_SIZE,
  type AppCommand,
  type AppCommandType,
  type BridgeEvent,
  type BridgeEventType,
  type CeoTaskBrief,
  type CeoTeamMember,
} from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type CeoDecide = Extract<AppCommand, { type: "ceo.decide" }>;
type CeoThinking = Extract<BridgeEvent, { type: "ceo.thinking" }>;
type CeoDecided = Extract<BridgeEvent, { type: "ceo.decided" }>;
type CeoFailed = Extract<BridgeEvent, { type: "ceo.failed" }>;

export type CeoContractTypeTests = [
  // Protocole v6 et suivants : la décision du CEO est un ajout que l'app exige du bridge (la
  // version exacte est vérifiée par le dernier changement de protocole, `step-verdict.typetest.ts`).
  Expect<Equal<Exclude<typeof PROTOCOL_VERSION, 1 | 2 | 3 | 4 | 5>, typeof PROTOCOL_VERSION>>,
  // La décision reste présente ; la discussion (#126) ajoute ses propres messages
  // (`ceo-chat.typetest.ts`), sans rien changer à ceux-ci.
  Expect<Equal<Extract<AppCommandType, "ceo.decide">, "ceo.decide">>,
  Expect<
    Equal<
      Extract<BridgeEventType, "ceo.thinking" | "ceo.decided" | "ceo.failed">,
      "ceo.thinking" | "ceo.decided" | "ceo.failed"
    >
  >,
  Expect<Equal<CeoDecisionKind, "assign" | "hire">>,
  Expect<Equal<CeoDecision["kind"], CeoDecisionKind>>,
  Expect<
    Equal<
      CeoFailureReason,
      | "invalid_request"
      | "ceo_busy"
      | "invalid_decision"
      | "timeout"
      | "execution_error"
      | "not_signed_in"
    >
  >,
  Expect<Equal<(typeof CEO_DECISION_KINDS)[number], CeoDecisionKind>>,
  Expect<Equal<(typeof CEO_FAILURE_REASONS)[number], CeoFailureReason>>,
  Expect<Equal<keyof CeoTaskBrief, "id" | "title" | "description">>,
  Expect<
    Equal<
      keyof CeoTeamMember,
      "agentId" | "name" | "role" | "officeId" | "officeName" | "project" | "busy"
    >
  >,
  Expect<Equal<keyof CeoDecide, "type" | "requestId" | "task" | "team" | "model">>,
  Expect<Equal<CeoDecide["team"], CeoTeamMember[]>>,
  Expect<Equal<keyof CeoThinking, "type" | "requestId" | "taskId">>,
  Expect<Equal<keyof CeoDecided, "type" | "requestId" | "taskId" | "decision" | "usage">>,
  Expect<Equal<CeoDecided["decision"], CeoDecision>>,
  Expect<Equal<keyof CeoFailed, "type" | "requestId" | "taskId" | "reason" | "message">>,
  Expect<Equal<CeoFailed["reason"], CeoFailureReason>>,
];

const member: CeoTeamMember = {
  agentId: "a-front",
  name: "Camille",
  role: "Développeuse front",
  officeId: "o-web",
  officeName: "Studio Web",
  project: "boutique",
  busy: false,
};

export const ceoContractValues = {
  command: {
    type: "ceo.decide",
    requestId: "r-1",
    task: { id: "t-1", title: "Corriger le bouton de paiement sur mobile", description: "" },
    team: [member],
    model: "",
  } satisfies AppCommand,
  thinking: { type: "ceo.thinking", requestId: "r-1", taskId: "t-1" } satisfies BridgeEvent,
  assigned: {
    type: "ceo.decided",
    requestId: "r-1",
    taskId: "t-1",
    decision: { kind: "assign", agentId: "a-front", reason: "Front-end mobile." },
  } satisfies BridgeEvent,
  reformulated: {
    kind: "assign",
    agentId: "a-front",
    reason: "Front-end mobile.",
    reformulatedPrompt: "Corrige le bouton de paiement sur mobile.",
  } satisfies CeoDecision,
  hire: {
    kind: "hire",
    suggestedRole: "Designer UI",
    reason: "Personne n'a ce profil.",
  } satisfies CeoDecision,
  failed: {
    type: "ceo.failed",
    requestId: "r-1",
    taskId: "t-1",
    reason: "invalid_decision",
    message: "Réponse du CEO invalide.",
  } satisfies BridgeEvent,
  bounds: [
    MAX_CEO_REASON_LENGTH,
    MAX_CEO_SUGGESTED_ROLE_LENGTH,
    MAX_CEO_REFORMULATED_PROMPT_LENGTH,
    CEO_DECISION_TIMEOUT_MS,
    MAX_CEO_TEAM_SIZE,
    MAX_CEO_BRIEF_TITLE_LENGTH,
    MAX_CEO_BRIEF_DESCRIPTION_LENGTH,
    MAX_CEO_BRIEF_FIELD_LENGTH,
  ] satisfies number[],
  requestIdPattern: CEO_REQUEST_ID_PATTERN satisfies RegExp,
  kinds: CEO_DECISION_KINDS satisfies readonly CeoDecisionKind[],
  failureReasons: CEO_FAILURE_REASONS satisfies readonly CeoFailureReason[],
  protocolVersion: PROTOCOL_VERSION satisfies number,
};

export const ceoContractRejections: CeoDecision[] = [
  // @ts-expect-error une affectation désigne un agent
  { kind: "assign", reason: "Sans agent." },
  // @ts-expect-error une affectation n'a pas de rôle suggéré
  { kind: "assign", agentId: "a-front", reason: "r", suggestedRole: "Designer UI" },
  // @ts-expect-error une suggestion d'embauche ne désigne aucun agent
  { kind: "hire", agentId: "a-front", suggestedRole: "Designer UI", reason: "r" },
  // @ts-expect-error la justification est obligatoire
  { kind: "hire", suggestedRole: "Designer UI" },
  // @ts-expect-error le découpage en sous-tâches est reporté (hors MVP)
  { kind: "assign", agentId: "a-front", reason: "r", subtasks: [] },
];
