/**
 * Tests de types du contrat des modèles accessibles au compte (#125). Vérifiés par le compilateur
 * (`pnpm --filter @open-space/shared test`, qui lance `tsc --noEmit`). Un `@ts-expect-error`
 * inutile est lui-même une erreur : chaque forme interdite doit bien être refusée. Ce fichier n'est
 * exporté par aucun point d'entrée.
 */
import { MODEL_ALIASES, PROTOCOL_VERSION, type ModelAlias } from "../domain";
import type {
  AppCommand,
  AppCommandType,
  BridgeEvent,
  BridgeEventType,
  ModelAvailability,
} from "./protocol";
import { APP_COMMAND_TYPES, BRIDGE_EVENT_TYPES } from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type ModelsCheck = Extract<AppCommand, { type: "models.check" }>;
type ModelsChecked = Extract<BridgeEvent, { type: "models.checked" }>;

export type ModelAvailabilityContractTypeTests = [
  // Protocole v10 : un bridge v9 répondrait `error` à `models.check` ; il est refusé proprement.
  Expect<
    Equal<
      Exclude<typeof PROTOCOL_VERSION, 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9>,
      typeof PROTOCOL_VERSION
    >
  >,
  // Alias de modèle : exactement ceux-ci, jamais un identifiant de version.
  Expect<Equal<ModelAlias, "haiku" | "sonnet" | "opus">>,
  Expect<Equal<(typeof MODEL_ALIASES)[number], ModelAlias>>,
  // Types de messages : exactement ceux-ci.
  Expect<Equal<Extract<AppCommandType, `models.${string}`>, "models.check">>,
  Expect<Equal<Extract<BridgeEventType, `models.${string}`>, "models.checked">>,
  // La demande ne porte rien : le bridge interroge le compte avec ses propres options.
  Expect<Equal<keyof ModelsCheck, "type">>,
  Expect<Equal<keyof ModelsChecked, "type" | "models">>,
  Expect<Equal<ModelsChecked["models"], ModelAvailability>>,
  // Connu : la liste des alias accessibles ; inconnu : rien (repli, tout est proposé).
  Expect<Equal<ModelAvailability["status"], "known" | "unknown">>,
  Expect<
    Equal<
      Extract<ModelAvailability, { status: "known" }>,
      { status: "known"; available: ModelAlias[] }
    >
  >,
  Expect<Equal<Extract<ModelAvailability, { status: "unknown" }>, { status: "unknown" }>>,
];

export const modelAvailabilityContractValues = {
  check: { type: "models.check" } satisfies AppCommand,
  known: {
    type: "models.checked",
    models: { status: "known", available: ["haiku", "sonnet"] },
  } satisfies BridgeEvent,
  unknown: { type: "models.checked", models: { status: "unknown" } } satisfies BridgeEvent,
  aliases: MODEL_ALIASES satisfies readonly ModelAlias[],
  // Les tables des types connus sont complétées (premier filtre du bridge et du codec web).
  commandTypes: APP_COMMAND_TYPES satisfies readonly AppCommandType[],
  eventTypes: BRIDGE_EVENT_TYPES satisfies readonly BridgeEventType[],
  protocolVersion: PROTOCOL_VERSION satisfies number,
};

export const modelAvailabilityRejections: ModelAvailability[] = [
  // @ts-expect-error aucun identifiant de version ne quitte le bridge
  { status: "known", available: ["claude-sonnet-4-5"] },
  // @ts-expect-error un état inconnu ne porte pas de liste
  { status: "unknown", available: [] },
  // @ts-expect-error l'état connu porte toujours sa liste
  { status: "known" },
  // @ts-expect-error pas d'autre état
  { status: "partial", available: ["opus"] },
];

export const modelsCheckRejections: AppCommand[] = [
  // @ts-expect-error la demande ne transmet aucun modèle
  { type: "models.check", models: ["opus"] },
];
