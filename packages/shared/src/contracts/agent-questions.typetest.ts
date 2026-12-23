/**
 * Tests de types du contrat de la question d'un agent (#326, v32), vérifiés par le compilateur
 * (`pnpm --filter @open-space/shared test`). Ce fichier n'est exporté par aucun point d'entrée.
 */
import type { BridgeEvent, TaskQuestionEvent } from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type Snapshot = Extract<BridgeEvent, { type: "bridge.snapshot" }>;

export type AgentQuestionContractTypeTests = [
  Expect<Equal<keyof TaskQuestionEvent, "type" | "taskId" | "agentId" | "attemptId" | "question">>,
  Expect<Equal<Extract<BridgeEvent, { type: "task.question" }>, TaskQuestionEvent>>,
  // Rejouée à une connexion tardive : une question posée sans onglet ouvert n'est pas perdue.
  Expect<Equal<Extract<Snapshot["finished"][number], TaskQuestionEvent>, TaskQuestionEvent>>,
];
