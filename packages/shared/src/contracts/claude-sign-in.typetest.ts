/**
 * Tests de types du contrat de connexion de Claude sur l'ordinateur relié (#163). Vérifiés par le
 * compilateur (`tsc --noEmit`). Ce fichier n'est exporté par aucun point d'entrée.
 */
import type { PROTOCOL_VERSION } from "../domain";
import type {
  AppCommand,
  AppCommandType,
  BridgeEvent,
  BridgeEventType,
  ClaudeSignInStatus,
} from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type ClaudeCheck = Extract<AppCommand, { type: "claude.check" }>;
type ClaudeChecked = Extract<BridgeEvent, { type: "claude.checked" }>;

export type ClaudeSignInContractTypeTests = [
  // Protocole v12 : un bridge v11 répondrait `error` à `claude.check` ; il est refusé proprement.
  Expect<
    Equal<
      Exclude<typeof PROTOCOL_VERSION, 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11>,
      typeof PROTOCOL_VERSION
    >
  >,
  // `claude.login` (#216, v25) demande la connexion ; `claude.check` reste la seule vérification.
  Expect<Equal<Extract<AppCommandType, `claude.check${string}`>, "claude.check">>,
  // Seule réponse à `claude.check` ; `claude.usage` (#15) est un état poussé, pas une réponse.
  Expect<Equal<Extract<BridgeEventType, `claude.check${string}`>, "claude.checked">>,
  // La demande ne porte rien ; la réponse dit seulement si Claude est connecté (jamais la méthode).
  Expect<Equal<keyof ClaudeCheck, "type">>,
  Expect<Equal<keyof ClaudeChecked, "type" | "signIn">>,
  Expect<Equal<ClaudeSignInStatus, "signed_in" | "signed_out" | "unknown">>,
];

export const claudeSignInContractValues = {
  check: { type: "claude.check" } satisfies AppCommand,
  checked: { type: "claude.checked", signIn: "signed_out" } satisfies BridgeEvent,
};

// @ts-expect-error la méthode d'identification ne quitte jamais le bridge
export const leakedMethod: BridgeEvent = { type: "claude.checked", signIn: "api_key" };
