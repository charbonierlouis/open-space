/**
 * Tests de types de « Toujours autoriser » pendant la session (#207, extension de la v21 ; cible
 * `skill` ajoutée par #209, v22) : `permission.response.alwaysAllow`, facultatif, seulement avec
 * `allow: true`, et cible partagée `AlwaysAllowTarget`. Vérifiés par le compilateur
 * (`pnpm --filter @open-space/shared test`, qui lance `tsc --noEmit`). Un `@ts-expect-error`
 * inutile est lui-même une erreur. Ce fichier n'est exporté par aucun point d'entrée.
 */
import type {
  AgentCapability,
  AlwaysAllowTarget,
  CONNECTOR_LEVELS_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  alwaysAllowTargetOf,
} from "../domain";
import type { AppCommand } from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type PermissionResponse = Extract<AppCommand, { type: "permission.response" }>;

export type AlwaysAllowContractTypeTests = [
  // Introduit avec la v21 (même seuil de négociation) ; la v22 n'en change pas la forme.
  Expect<
    Equal<
      Exclude<
        typeof PROTOCOL_VERSION,
        1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20
      >,
      typeof PROTOCOL_VERSION
    >
  >,
  Expect<Equal<typeof CONNECTOR_LEVELS_PROTOCOL_VERSION, 21>>,
  // « Toujours » : un drapeau littéral, absent = accord pour cet appel seulement.
  Expect<Equal<Extract<PermissionResponse, { allow: true }>["alwaysAllow"], true | undefined>>,
  // Un refus ne porte jamais « toujours ».
  Expect<Equal<Extract<PermissionResponse, { allow: false }>["alwaysAllow"], undefined>>,
  // Cible du relèvement : un connecteur, une capacité qui peut être automatique (jamais web), ou
  // une skill de l'espace de travail (v22, #209).
  Expect<
    Equal<
      AlwaysAllowTarget,
      | { readonly kind: "connector"; readonly connectorId: string }
      | { readonly kind: "capability"; readonly capability: Exclude<AgentCapability, "web"> }
      | { readonly kind: "skill"; readonly skill: string }
    >
  >,
  // La cible d'un appel de `Skill` dépend de son entrée : l'entrée est un paramètre obligatoire.
  Expect<Equal<Parameters<typeof alwaysAllowTargetOf>, [toolName: string, input: unknown]>>,
];

declare const allow: boolean;

export const alwaysAllowContractValues = {
  // Site v21 vers un bridge v21 : « Toujours autoriser ».
  always: { type: "permission.response", requestId: "r1", allow: true, alwaysAllow: true },
  // Accord pour cet appel seulement (et seule forme envoyée à un bridge ≤ v20).
  once: { type: "permission.response", requestId: "r1", allow: true },
  denied: { type: "permission.response", requestId: "r1", allow: false, message: "Non." },
  // Le lien du site construit la réponse à partir d'un booléen : toujours accepté sans le drapeau.
  fromBoolean: { type: "permission.response", requestId: "r1", allow },
} satisfies Record<string, AppCommand>;

export const alwaysDenied: AppCommand = {
  type: "permission.response",
  requestId: "r1",
  allow: false,
  // @ts-expect-error « toujours » n'accompagne qu'un accord
  alwaysAllow: true,
};

export const alwaysFalse: AppCommand = {
  type: "permission.response",
  requestId: "r1",
  allow: true,
  // @ts-expect-error drapeau littéral : `false` s'écrit en omettant le champ
  alwaysAllow: false,
};

export const alwaysScope: AppCommand = {
  type: "permission.response",
  requestId: "r1",
  allow: true,
  // @ts-expect-error un drapeau, pas une portée textuelle
  alwaysAllow: "session",
};
