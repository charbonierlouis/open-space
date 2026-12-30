/**
 * Tests de types du contrat de la pause d'une tâche (#422), vérifiés par le compilateur
 * (`pnpm --filter @open-space/shared test`). Ce fichier n'est exporté par aucun point d'entrée.
 */
import type { TaskControlRejectionReason } from "../domain";
import type { AppCommand, BridgeEvent, PausedTask } from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type Assign = Extract<AppCommand, { type: "task.assign" }>;
type Resume = Extract<AppCommand, { type: "task.resume" }>;
type Snapshot = Extract<BridgeEvent, { type: "bridge.snapshot" }>;
type Rejected = Extract<BridgeEvent, { type: "task.control_rejected" }>;

export type TaskPauseContractTypeTests = [
  // La reprise porte tout ce que porte l'affectation (droits actuels), sauf la consigne et la sorte.
  Expect<Equal<keyof Resume, Exclude<keyof Assign, "prompt" | "stepKind">>>,
  Expect<Equal<keyof PausedTask, "taskId" | "agentId" | "attemptId">>,
  Expect<Equal<Snapshot["paused"], PausedTask[] | undefined>>,
  Expect<Equal<Rejected["reason"], TaskControlRejectionReason>>,
];
