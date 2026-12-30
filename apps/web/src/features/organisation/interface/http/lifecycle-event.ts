import { TASK_FAILURE_REASONS, type TaskFailureReason } from "@open-space/shared/domain";
import { z } from "zod";
import { readStepVerdict } from "../../domain/step-verdict";
import type { RejectionReason } from "../../domain/task";
import type { TaskLifecycleEvent } from "../../domain/task-lifecycle";

// Relais des fins de session : le navigateur reçoit les `BridgeEvent` du bridge et renvoie ceux du
// cycle de vie d'une tâche. Ici : validation de leur **forme** (celle du protocole) puis traduction
// en événement du domaine ; les règles (consommation positive, machine à états) restent au domaine.

const id = z.uuid();
const taskRef = { taskId: id, agentId: id, attemptId: id };

// Énumérations du protocole (contracts/protocol.ts) : si elles changent, ce typage l'impose ici.
// Exception : `invalid_command`, motif propre au site (voir `RejectionReason`).
const failureReasons = TASK_FAILURE_REASONS satisfies readonly TaskFailureReason[];
const rejectionReasons = [
  "agent_busy",
  "task_already_running",
  "capacity_reached",
  "invalid_working_directory",
  "invalid_command",
] as const satisfies readonly RejectionReason[];

const usage = z.strictObject({
  inputTokens: z.number(),
  outputTokens: z.number(),
  cacheReadInputTokens: z.number(),
  cacheCreationInputTokens: z.number(),
  costUsd: z.number(),
  durationMs: z.number(),
  numTurns: z.number(),
});

export const bridgeEventSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("task.started"), ...taskRef }),
  z.strictObject({
    type: z.literal("task.completed"),
    ...taskRef,
    result: z.string(),
    truncated: z.boolean(),
    usage,
    // Forme revalidée par le domaine (`readStepVerdict`) : un verdict illisible devient un KO manquant.
    verdict: z.unknown().optional(),
    // Livrables (#124) : métadonnées seulement, JAMAIS de contenu (le schéma est strict : un champ de
    // contenu refuse l'événement). La liste n'est pas fiable : chaque entrée est revalidée par le
    // domaine (`selectDeliverables`) et une entrée invalide est ignorée, pas l'événement entier,
    // pour qu'une métadonnée douteuse ne fasse jamais perdre la fin d'une tâche.
    deliverables: z.array(z.unknown()).optional(),
    // Accepté (le bridge l'envoie) mais ignoré : la troncature n'est ni stockée ni affichée.
    deliverablesTruncated: z.boolean().optional(),
  }),
  z.strictObject({
    type: z.literal("task.failed"),
    ...taskRef,
    reason: z.enum(failureReasons),
    message: z.string(),
    usage: usage.optional(),
  }),
  z.strictObject({
    type: z.literal("task.rejected"),
    ...taskRef,
    reason: z.enum(rejectionReasons),
    message: z.string(),
  }),
  // Longueur et contenu : règles du domaine (`askQuestion`).
  z.strictObject({ type: z.literal("task.question"), ...taskRef, question: z.string() }),
  z.strictObject({ type: z.literal("task.paused"), ...taskRef }),
]);

export type RelayedBridgeEvent = z.output<typeof bridgeEventSchema>;

/** Types d'événements relayés ; tout autre type est refusé (422), pas ignoré en silence. */
export const RELAYED_EVENT_TYPES: ReadonlySet<string> = new Set(
  bridgeEventSchema.options.map((option) => option.shape.type.value),
);

/** Valeur du champ `type` d'un corps JSON, ou `null` s'il n'est pas un objet avec un type textuel. */
export function eventType(body: unknown): string | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const type = (body as { type?: unknown }).type;
  return typeof type === "string" ? type : null;
}

/** DTO du protocole → événement du domaine (`truncated` devient `resultTruncated`). */
export function toLifecycleEvent(event: RelayedBridgeEvent): TaskLifecycleEvent {
  switch (event.type) {
    case "task.started":
      return {
        type: "started",
        taskId: event.taskId,
        agentId: event.agentId,
        attemptId: event.attemptId,
      };
    case "task.completed": {
      const verdict = readStepVerdict(event.verdict);
      return {
        type: "completed",
        taskId: event.taskId,
        agentId: event.agentId,
        attemptId: event.attemptId,
        result: event.result,
        resultTruncated: event.truncated,
        usage: event.usage,
        ...(verdict && { verdict }),
        ...(event.deliverables !== undefined && { deliverables: event.deliverables }),
      };
    }
    case "task.failed":
      return {
        type: "failed",
        taskId: event.taskId,
        agentId: event.agentId,
        attemptId: event.attemptId,
        reason: event.reason,
        message: event.message,
        usage: event.usage ?? null,
      };
    case "task.question":
      return {
        type: "question",
        taskId: event.taskId,
        agentId: event.agentId,
        attemptId: event.attemptId,
        question: event.question,
      };
    case "task.paused":
      return {
        type: "paused",
        taskId: event.taskId,
        agentId: event.agentId,
        attemptId: event.attemptId,
      };
    case "task.rejected":
      return {
        type: "rejected",
        taskId: event.taskId,
        agentId: event.agentId,
        attemptId: event.attemptId,
        reason: event.reason,
        message: event.message,
      };
  }
}
