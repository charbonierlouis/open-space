/**
 * Tests de types du contrat du message à un agent en tâche (#420), vérifiés par le compilateur
 * (`pnpm --filter @open-space/shared test`). Ce fichier n'est exporté par aucun point d'entrée.
 */
import type { TaskMessageRejectionReason } from "../domain";
import type { AppCommand, BridgeEvent, TaskMessageStatusEvent } from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type Command = Extract<AppCommand, { type: "task.message" }>;
type Rejected = Extract<TaskMessageStatusEvent, { status: "rejected" }>;

export type TaskMessageContractTypeTests = [
  Expect<Equal<keyof Command, "type" | "taskId" | "attemptId" | "messageId" | "text">>,
  Expect<Equal<Extract<BridgeEvent, { type: "task.message_status" }>, TaskMessageStatusEvent>>,
  Expect<Equal<TaskMessageStatusEvent["status"], "sent" | "read" | "rejected">>,
  Expect<Equal<Rejected["reason"], TaskMessageRejectionReason>>,
];
