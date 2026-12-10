/**
 * Tests de types des livrables (#124) : shared kernel (`domain/deliverables.ts`) et contrat du
 * protocole v11. Vérifiés par le compilateur (`pnpm --filter @open-space/shared test`, qui lance
 * `tsc --noEmit`). Un `@ts-expect-error` inutile est lui-même une erreur : chaque forme interdite
 * doit bien être refusée. Ce fichier n'est exporté par aucun point d'entrée.
 */
import {
  DEFAULT_DELIVERABLE_MIME,
  DELIVERABLE_CHUNK_DATA_LENGTH,
  DELIVERABLE_KINDS,
  DELIVERABLE_MCP_SERVER_NAME,
  DELIVERABLE_ORIGINS,
  DELIVERABLE_TYPES_BY_EXTENSION,
  MAX_DELIVERABLE_PATH_LENGTH,
  MAX_DELIVERABLE_READ_BYTES,
  MAX_DELIVERABLE_TITLE_LENGTH,
  MAX_DELIVERABLES_PER_TASK,
  PROTOCOL_VERSION,
  SENSITIVE_FILE_PATTERNS,
  SENSITIVE_PATH_SEGMENTS,
  type DeliverableKind,
  type DeliverableOrigin,
  type DeliverableType,
} from "../domain";
import type {
  AppCommand,
  AppCommandType,
  BridgeEvent,
  BridgeEventType,
  DeliverableAccessFailure,
  DeliverableReport,
  TaskCompletedEvent,
} from "./protocol";
import { APP_COMMAND_TYPES, BRIDGE_EVENT_TYPES, DELIVERABLE_REQUEST_ID_PATTERN } from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type DeliverableRead = Extract<AppCommand, { type: "deliverable.read" }>;
type DeliverableReveal = Extract<AppCommand, { type: "deliverable.reveal" }>;
type DeliverableChunk = Extract<BridgeEvent, { type: "deliverable.chunk" }>;
type DeliverableFailed = Extract<BridgeEvent, { type: "deliverable.failed" }>;
type DeliverableRevealed = Extract<BridgeEvent, { type: "deliverable.revealed" }>;

export type DeliverablesContractTypeTests = [
  // Protocole v11 : un bridge v10 répondrait `error` aux `deliverable.*` ; il est refusé proprement.
  // (au moins v11 : les versions suivantes gardent les livrables)
  Expect<
    Equal<
      Exclude<typeof PROTOCOL_VERSION, 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10>,
      typeof PROTOCOL_VERSION
    >
  >,
  // Types de livrables du socle : liste fermée, `other` compris.
  Expect<
    Equal<
      DeliverableKind,
      | "html"
      | "markdown"
      | "mermaid"
      | "image"
      | "csv"
      | "subtitles"
      | "pdf"
      | "json"
      | "code"
      | "text"
      | "document"
      | "spreadsheet"
      | "presentation"
      | "notebook"
      | "audio"
      | "video"
      | "other"
    >
  >,
  Expect<Equal<(typeof DELIVERABLE_KINDS)[number], DeliverableKind>>,
  Expect<Equal<DeliverableOrigin, "created" | "declared">>,
  Expect<Equal<(typeof DELIVERABLE_ORIGINS)[number], DeliverableOrigin>>,
  Expect<Equal<DeliverableType, { readonly kind: DeliverableKind; readonly mime: string }>>,
  // Types de messages : exactement ceux-ci.
  Expect<
    Equal<
      Extract<AppCommandType, `deliverable.${string}`>,
      "deliverable.read" | "deliverable.reveal"
    >
  >,
  Expect<
    Equal<
      Extract<BridgeEventType, `deliverable.${string}`>,
      "deliverable.chunk" | "deliverable.failed" | "deliverable.revealed"
    >
  >,
  // Désignation par projet + chemin relatif (le bridge est sans état : jamais par `taskId`).
  // `mode` (v15, #153) : facultatif, absent = lecture brute.
  Expect<Equal<keyof DeliverableRead, "type" | "requestId" | "workingDirectory" | "path" | "mode">>,
  Expect<Equal<keyof DeliverableReveal, "type" | "requestId" | "workingDirectory" | "path">>,
  // Morceaux : pas de type MIME sur le fil (déduit de la table partagée côté web).
  Expect<Equal<keyof DeliverableChunk, "type" | "requestId" | "seq" | "total" | "bytes" | "data">>,
  Expect<
    Equal<keyof DeliverableFailed, "type" | "requestId" | "reason" | "bytes" | "module" | "message">
  >,
  Expect<Equal<DeliverableFailed["reason"], DeliverableAccessFailure>>,
  Expect<Equal<keyof DeliverableRevealed, "type" | "requestId">>,
  Expect<
    Equal<
      DeliverableAccessFailure,
      | "invalid_request"
      | "not_found"
      | "outside_project"
      | "sensitive"
      | "not_a_file"
      | "too_large"
      | "unreadable"
      | "superseded"
      | "reveal_unavailable"
      | "unsupported_import"
      | "compile_error"
    >
  >,
  // Métadonnées remontées : pas de type (recalculé par le serveur), pas de contenu.
  Expect<Equal<keyof DeliverableReport, "path" | "title" | "bytes" | "origin">>,
  Expect<Equal<DeliverableReport["origin"], DeliverableOrigin>>,
  Expect<Equal<TaskCompletedEvent["deliverables"], DeliverableReport[] | undefined>>,
  Expect<Equal<TaskCompletedEvent["deliverablesTruncated"], boolean | undefined>>,
];

const report: DeliverableReport = {
  path: "maquettes/accueil.html",
  title: "Maquette de l'accueil",
  bytes: 4_096,
  origin: "created",
};

export const deliverablesContractValues = {
  completedWithout: {
    type: "task.completed",
    taskId: "t",
    agentId: "a",
    attemptId: "x",
    result: "ok",
    truncated: false,
    usage: {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      costUsd: 0,
      durationMs: 0,
      numTurns: 1,
    },
  } satisfies BridgeEvent,
  completedWith: {
    type: "task.completed",
    taskId: "t",
    agentId: "a",
    attemptId: "x",
    result: "ok",
    truncated: false,
    usage: {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      costUsd: 0,
      durationMs: 0,
      numTurns: 1,
    },
    deliverables: [report],
    deliverablesTruncated: false,
  } satisfies BridgeEvent,
  read: {
    type: "deliverable.read",
    requestId: "r1",
    workingDirectory: "site",
    path: "maquettes/accueil.html",
  } satisfies AppCommand,
  reveal: {
    type: "deliverable.reveal",
    requestId: "r2",
    workingDirectory: "site",
    path: "maquettes/accueil.html",
  } satisfies AppCommand,
  chunk: {
    type: "deliverable.chunk",
    requestId: "r1",
    seq: 0,
    total: 1,
    bytes: 0,
    data: "",
  } satisfies BridgeEvent,
  tooLarge: {
    type: "deliverable.failed",
    requestId: "r1",
    reason: "too_large",
    bytes: 30_000_000,
  } satisfies BridgeEvent,
  failed: {
    type: "deliverable.failed",
    requestId: "r1",
    reason: "sensitive",
  } satisfies BridgeEvent,
  revealed: { type: "deliverable.revealed", requestId: "r2" } satisfies BridgeEvent,
  html: DELIVERABLE_TYPES_BY_EXTENSION["html"] satisfies DeliverableType | undefined,
  defaultMime: DEFAULT_DELIVERABLE_MIME satisfies string,
  kinds: DELIVERABLE_KINDS satisfies readonly DeliverableKind[],
  origins: DELIVERABLE_ORIGINS satisfies readonly DeliverableOrigin[],
  protocolVersion: PROTOCOL_VERSION satisfies number,
  sensitiveSegments: SENSITIVE_PATH_SEGMENTS satisfies readonly string[],
  sensitivePatterns: SENSITIVE_FILE_PATTERNS satisfies readonly RegExp[],
  requestIdPattern: DELIVERABLE_REQUEST_ID_PATTERN satisfies RegExp,
  bounds: [
    MAX_DELIVERABLES_PER_TASK,
    MAX_DELIVERABLE_PATH_LENGTH,
    MAX_DELIVERABLE_TITLE_LENGTH,
    MAX_DELIVERABLE_READ_BYTES,
    DELIVERABLE_CHUNK_DATA_LENGTH,
  ] satisfies number[],
  serverName: DELIVERABLE_MCP_SERVER_NAME satisfies "open_space_deliverables",
  commandTypes: APP_COMMAND_TYPES satisfies readonly AppCommandType[],
  eventTypes: BRIDGE_EVENT_TYPES satisfies readonly BridgeEventType[],
};

export const deliverableCommandRejections: AppCommand[] = [
  // @ts-expect-error le chemin relatif est obligatoire
  { type: "deliverable.read", requestId: "r", workingDirectory: "site" },
  // @ts-expect-error le projet est obligatoire
  { type: "deliverable.read", requestId: "r", path: "a.md" },
  // @ts-expect-error jamais désigné par la tâche : le bridge oublie les tâches
  { type: "deliverable.read", requestId: "r", taskId: "t", path: "a.md" },
  // @ts-expect-error l'identifiant de requête est obligatoire
  { type: "deliverable.reveal", workingDirectory: "site", path: "a.md" },
];

export const deliverableEventRejections: BridgeEvent[] = [
  // @ts-expect-error raison inconnue
  { type: "deliverable.failed", requestId: "r", reason: "forbidden" },
  // @ts-expect-error aucun type MIME transmis
  { type: "deliverable.chunk", requestId: "r", seq: 0, total: 1, bytes: 0, data: "", mime: "x" },
];

export const deliverableReportRejections: DeliverableReport[] = [
  // @ts-expect-error le type n'est pas transmis : le serveur le recalcule depuis l'extension
  { ...report, kind: "html" },
  // @ts-expect-error origine inconnue
  { ...report, origin: "edited" },
];
