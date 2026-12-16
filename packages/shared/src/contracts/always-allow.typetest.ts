/**
 * Tests de types de « Toujours autoriser » pendant la session (#207, extension de la v21 non
 * publiée, sans montée de version) : `permission.response.alwaysAllow`, facultatif, seulement avec
 * `allow: true`, et cible partagée `AlwaysAllowTarget`. Vérifiés par le compilateur
 * (`pnpm --filter @open-space/shared test`, qui lance `tsc --noEmit`). Un `@ts-expect-error`
 * inutile est lui-même une erreur. Ce fichier n'est exporté par aucun point d'entrée.
 */
import type {
  AgentCapability,
  AlwaysAllowTarget,
  CONNECTOR_LEVELS_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
} from "../domain";
import type { AppCommand } from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type PermissionResponse = Extract<AppCommand, { type: "permission.response" }>;

export type AlwaysAllowContractTypeTests = [
  // Extension de la v21 non publiée : pas de montée de version, même seuil de négociation.
  Expect<Equal<typeof PROTOCOL_VERSION, 21>>,
  Expect<Equal<typeof CONNECTOR_LEVELS_PROTOCOL_VERSION, 21>>,
  // « Toujours » : un drapeau littéral, absent = accord pour cet appel seulement.
  Expect<Equal<Extract<PermissionResponse, { allow: true }>["alwaysAllow"], true | undefined>>,
  // Un refus ne porte jamais « toujours ».
  Expect<Equal<Extract<PermissionResponse, { allow: false }>["alwaysAllow"], undefined>>,
  // Cible du relèvement : un connecteur, ou une capacité qui peut être automatique (jamais web).
  Expect<
    Equal<
      AlwaysAllowTarget,
      | { readonly kind: "connector"; readonly connectorId: string }
      | { readonly kind: "capability"; readonly capability: Exclude<AgentCapability, "web"> }
    >
  >,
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
  // @ts-expect-error « toujours » n'accompagne qu'un accord
  allow: false,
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
