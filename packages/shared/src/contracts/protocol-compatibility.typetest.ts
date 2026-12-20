/**
 * Tests de types de la compatibilité du protocole (#155) : plage négociée à la poignée de main,
 * refus enrichi, mode de lancement du bridge et mise à jour de l'assistant. Vérifiés par le
 * compilateur (`pnpm --filter @open-space/shared test`, qui lance `tsc --noEmit`). Un
 * `@ts-expect-error` inutile est lui-même une erreur : chaque forme interdite doit bien être
 * refusée. Ce fichier n'est exporté par aucun point d'entrée.
 */
import type {
  BridgeUpdateState,
  LaunchMode,
  MAINTENANCE_SESSION_TIMEOUT_MS,
  MIN_PROTOCOL_VERSION,
  OutdatedSide,
  PROTOCOL_VERSION,
} from "../domain";
import type { AppCommand, AppCommandType, BridgeEvent, BridgeEventType } from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type AppHello = Extract<AppCommand, { type: "app.hello" }>;
type AppPair = Extract<AppCommand, { type: "app.pair" }>;
type BridgeHello = Extract<BridgeEvent, { type: "bridge.hello" }>;
type ProtocolMismatch = Extract<
  BridgeEvent,
  { type: "bridge.rejected"; reason: "protocol_mismatch" }
>;
type OtherRejection = Exclude<
  Extract<BridgeEvent, { type: "bridge.rejected" }>,
  { reason: "protocol_mismatch" }
>;
type BridgeUpdate = Extract<AppCommand, { type: "bridge.update" }>;
type BridgeUpdateStatus = Extract<BridgeEvent, { type: "bridge.update_status" }>;

export type ProtocolCompatibilityContractTypeTests = [
  // Protocole v13 ou plus (#155) : ce build parle [MIN_PROTOCOL_VERSION, PROTOCOL_VERSION] ; la
  // version exacte est épinglée par le dernier contrat. Minimum relevé de 12 à 27 par #290.
  Expect<
    Equal<
      Exclude<typeof PROTOCOL_VERSION, 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12>,
      typeof PROTOCOL_VERSION
    >
  >,
  Expect<Equal<typeof MIN_PROTOCOL_VERSION, 27>>,
  Expect<Equal<typeof MAINTENANCE_SESSION_TIMEOUT_MS, number>>,
  // Langage ubiquitaire.
  Expect<Equal<LaunchMode, "desktop" | "cli">>,
  Expect<Equal<OutdatedSide, "app" | "bridge">>,
  Expect<
    Equal<
      BridgeUpdateState,
      "checking" | "up_to_date" | "downloading" | "installing" | "busy" | "unsupported" | "failed"
    >
  >,
  // Poignée de main : `protocolVersion` = minimum de l'app, `maxProtocolVersion` facultatif.
  Expect<Equal<keyof AppHello, "type" | "protocolVersion" | "maxProtocolVersion" | "token">>,
  Expect<Equal<keyof AppPair, "type" | "protocolVersion" | "maxProtocolVersion" | "code">>,
  Expect<Equal<AppHello["maxProtocolVersion"], number | undefined>>,
  // `bridge.hello` : version négociée et mode de lancement (obligatoire en v13).
  Expect<Equal<keyof BridgeHello, "type" | "protocolVersion" | "bridgeVersion" | "launchMode">>,
  Expect<Equal<BridgeHello["launchMode"], LaunchMode>>,
  // Refus : les détails de compatibilité n'accompagnent que `protocol_mismatch`.
  Expect<
    Equal<
      keyof ProtocolMismatch,
      | "type"
      | "reason"
      | "protocolVersion"
      | "minProtocolVersion"
      | "outdated"
      | "launchMode"
      | "maintenance"
    >
  >,
  Expect<Equal<ProtocolMismatch["maintenance"], true | undefined>>,
  Expect<Equal<keyof OtherRejection, "type" | "reason" | "protocolVersion">>,
  // Mise à jour de l'assistant : une seule commande et une seule réponse, préfixe `bridge.`.
  Expect<Equal<Extract<AppCommandType, `bridge.${string}`>, "bridge.update">>,
  Expect<Equal<Extract<BridgeEventType, "bridge.update_status">, "bridge.update_status">>,
  Expect<Equal<keyof BridgeUpdate, "type" | "requestId" | "force">>,
  Expect<
    Equal<
      keyof BridgeUpdateStatus,
      "type" | "requestId" | "state" | "runningAgents" | "percent" | "version"
    >
  >,
  Expect<Equal<BridgeUpdateStatus["state"], BridgeUpdateState>>,
];

export const protocolCompatibilityContractValues = {
  // Site v12 : pas de maximum, plage [12, 12].
  legacyHello: { type: "app.hello", protocolVersion: 12, token: "t" } satisfies AppCommand,
  // Site v13 : minimum 12 (accepté tel quel par la comparaison stricte d'un bridge v12), maximum 13.
  hello: {
    type: "app.hello",
    protocolVersion: 12,
    maxProtocolVersion: 13,
    token: "t",
  } satisfies AppCommand,
  pair: {
    type: "app.pair",
    protocolVersion: 12,
    maxProtocolVersion: 13,
    code: "K7M4QX",
  } satisfies AppCommand,
  bridgeHello: {
    type: "bridge.hello",
    protocolVersion: 13,
    bridgeVersion: "1.2.3",
    launchMode: "desktop",
  } satisfies BridgeEvent,
  // Refus d'un bridge ≤ v12 : sans les champs facultatifs.
  legacyMismatch: {
    type: "bridge.rejected",
    reason: "protocol_mismatch",
    protocolVersion: 12,
  } satisfies BridgeEvent,
  maintenance: {
    type: "bridge.rejected",
    reason: "protocol_mismatch",
    protocolVersion: 13,
    minProtocolVersion: 12,
    outdated: "bridge",
    launchMode: "desktop",
    maintenance: true,
  } satisfies BridgeEvent,
  invalidToken: {
    type: "bridge.rejected",
    reason: "invalid_token",
    protocolVersion: 13,
  } satisfies BridgeEvent,
  update: { type: "bridge.update", requestId: "r1" } satisfies AppCommand,
  forcedUpdate: { type: "bridge.update", requestId: "r1", force: true } satisfies AppCommand,
  busy: {
    type: "bridge.update_status",
    requestId: "r1",
    state: "busy",
    runningAgents: 2,
  } satisfies BridgeEvent,
  downloading: {
    type: "bridge.update_status",
    requestId: "r1",
    state: "downloading",
    percent: 40,
  } satisfies BridgeEvent,
};

export const leakedCompatibility: BridgeEvent = {
  type: "bridge.rejected",
  reason: "invalid_token",
  protocolVersion: 13,
  // @ts-expect-error les détails de compatibilité n'accompagnent que `protocol_mismatch`
  launchMode: "cli",
};

export const remoteFeed: AppCommand = {
  type: "bridge.update",
  requestId: "r1",
  // @ts-expect-error le site ne choisit ni la source ni la version de la mise à jour
  url: "https://example.com/update.zip",
};

export const unknownLaunchMode: BridgeEvent = {
  type: "bridge.hello",
  protocolVersion: 13,
  bridgeVersion: "1.2.3",
  // @ts-expect-error mode de lancement hors du langage ubiquitaire
  launchMode: "server",
};
