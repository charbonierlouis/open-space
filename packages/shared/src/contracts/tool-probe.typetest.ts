/**
 * Tests de types de la sonde d'adresse MCP (#192, protocole v20) : `tools.probe` →
 * `tools.probed` (issue fermée, transport et nom annoncé seulement là où ils ont un sens), bornes du
 * shared kernel et version d'introduction négociée. Vérifiés par le compilateur
 * (`pnpm --filter @open-space/shared test`, qui lance `tsc --noEmit`). Un `@ts-expect-error`
 * inutile est lui-même une erreur : chaque forme interdite doit bien être refusée. Ce fichier n'est
 * exporté par aucun point d'entrée.
 */
import {
  TOOL_PROBE_DEADLINE_MS,
  TOOL_PROBE_OUTCOMES,
  TOOL_PROBE_REQUEST_ID_PATTERN,
  TOOL_PROBE_WINDOW_MS,
  type ToolProbeOutcome,
} from "../domain";
import type {
  MAX_TOOL_PROBES_PER_WINDOW,
  MIN_PROTOCOL_VERSION,
  OAUTH_CONNECTION_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  TOOL_PROBE_PROTOCOL_VERSION,
} from "../domain";
import type {
  AppCommand,
  AppCommandType,
  BridgeEvent,
  BridgeEventType,
  TOOL_PROBE_PROTOCOL_VERSION as CONTRACT_TOOL_PROBE_PROTOCOL_VERSION,
  ToolProbeResult,
} from "./protocol";
import { APP_COMMAND_TYPES, BRIDGE_EVENT_TYPES } from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type ToolsProbe = Extract<AppCommand, { type: "tools.probe" }>;
type ToolsProbed = Extract<BridgeEvent, { type: "tools.probed" }>;
/** Membre de `tools.probed` qui porte l'issue `O` (certains membres regroupent plusieurs issues). */
type Probed<O extends ToolProbeOutcome> = ToolsProbed extends infer M
  ? M extends { outcome: infer X }
    ? O extends X
      ? M
      : never
    : never
  : never;

export type ToolProbeContractTypeTests = [
  // Protocole v20 ou plus : ajout pur, négocié ; la plage reste ouverte aux pairs v12 à v19.
  Expect<
    Equal<
      Exclude<
        typeof PROTOCOL_VERSION,
        1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19
      >,
      typeof PROTOCOL_VERSION
    >
  >,
  Expect<Equal<typeof MIN_PROTOCOL_VERSION, 12>>,
  Expect<Equal<typeof TOOL_PROBE_PROTOCOL_VERSION, 20>>,
  Expect<Equal<typeof CONTRACT_TOOL_PROBE_PROTOCOL_VERSION, 20>>,
  Expect<Equal<typeof OAUTH_CONNECTION_PROTOCOL_VERSION, 19>>,
  // Commande : une adresse et l'identifiant qui rattache la réponse, rien d'autre (ni en-tête, ni
  // transport, ni identifiant : le bridge déduit tout du serveur).
  Expect<Equal<keyof ToolsProbe, "type" | "requestId" | "url">>,
  Expect<Equal<ToolsProbe["url"], string>>,
  Expect<Equal<ToolsProbe["requestId"], string>>,
  // Issue fermée, listée à l'identique par la constante.
  Expect<
    Equal<
      ToolProbeOutcome,
      | "open"
      | "oauth"
      | "key_required"
      | "not_mcp"
      | "unreachable"
      | "invalid"
      | "forbidden_address"
      | "rate_limited"
    >
  >,
  Expect<Equal<(typeof TOOL_PROBE_OUTCOMES)[number], ToolProbeOutcome>>,
  // Réponse : l'enveloppe et le résultat, discriminé par `outcome`.
  Expect<Equal<ToolsProbed, { type: "tools.probed"; requestId: string } & ToolProbeResult>>,
  Expect<Equal<ToolsProbed["outcome"], ToolProbeOutcome>>,
  // `open` : transport obligatoire, nom annoncé facultatif (absent pour l'ancien transport SSE).
  Expect<
    Equal<keyof Probed<"open">, "type" | "requestId" | "outcome" | "transport" | "serverName">
  >,
  Expect<Equal<Probed<"open">["transport"], "http" | "sse">>,
  Expect<Equal<Probed<"open">["serverName"], string | undefined>>,
  // `oauth` / `key_required` : transport facultatif (l'authentification peut le cacher), aucun nom.
  Expect<Equal<keyof Probed<"oauth">, "type" | "requestId" | "outcome" | "transport">>,
  Expect<Equal<keyof Probed<"key_required">, "type" | "requestId" | "outcome" | "transport">>,
  Expect<Equal<Probed<"oauth">["transport"], "http" | "sse" | undefined>>,
  // Autres issues : rien d'autre que l'issue (jamais un texte du serveur sondé).
  Expect<Equal<keyof Probed<"not_mcp">, "type" | "requestId" | "outcome">>,
  Expect<Equal<keyof Probed<"unreachable">, "type" | "requestId" | "outcome">>,
  Expect<Equal<keyof Probed<"invalid">, "type" | "requestId" | "outcome">>,
  Expect<Equal<keyof Probed<"forbidden_address">, "type" | "requestId" | "outcome">>,
  Expect<Equal<keyof Probed<"rate_limited">, "type" | "requestId" | "outcome">>,
  // Bornes partagées.
  Expect<Equal<typeof MAX_TOOL_PROBES_PER_WINDOW, 10>>,
  Expect<Equal<typeof TOOL_PROBE_WINDOW_MS, 60_000>>,
  Expect<Equal<typeof TOOL_PROBE_DEADLINE_MS, 15_000>>,
  // Une commande et un événement nouveaux.
  Expect<Equal<Extract<AppCommandType, "tools.probe">, "tools.probe">>,
  Expect<Equal<Extract<BridgeEventType, "tools.probed">, "tools.probed">>,
];

export const toolProbeContractValues = {
  probe: {
    type: "tools.probe",
    requestId: "probe-1",
    url: "https://mcp.example.com/mcp",
  } satisfies AppCommand,
  open: {
    type: "tools.probed",
    requestId: "probe-1",
    outcome: "open",
    transport: "http",
    serverName: "Example",
  } satisfies BridgeEvent,
  openSse: {
    type: "tools.probed",
    requestId: "probe-1",
    outcome: "open",
    transport: "sse",
  } satisfies BridgeEvent,
  oauth: { type: "tools.probed", requestId: "probe-1", outcome: "oauth" } satisfies BridgeEvent,
  keyRequiredSse: {
    type: "tools.probed",
    requestId: "probe-1",
    outcome: "key_required",
    transport: "sse",
  } satisfies BridgeEvent,
  rateLimited: {
    type: "tools.probed",
    requestId: "probe-1",
    outcome: "rate_limited",
  } satisfies BridgeEvent,
  outcomes: TOOL_PROBE_OUTCOMES,
  requestIdPattern: TOOL_PROBE_REQUEST_ID_PATTERN satisfies RegExp,
  window: TOOL_PROBE_WINDOW_MS satisfies number,
  deadline: TOOL_PROBE_DEADLINE_MS satisfies number,
  listedCommand: APP_COMMAND_TYPES.includes("tools.probe"),
  listedEvent: BRIDGE_EVENT_TYPES.includes("tools.probed"),
};

// @ts-expect-error un serveur ouvert a toujours un transport connu
export const openWithoutTransport: BridgeEvent = {
  type: "tools.probed",
  requestId: "probe-1",
  outcome: "open",
};

export const nameOnOauth: BridgeEvent = {
  type: "tools.probed",
  requestId: "probe-1",
  outcome: "oauth",
  // @ts-expect-error le nom annoncé n'est lu que d'un `initialize` réussi
  serverName: "Example",
};

export const transportOnInvalid: BridgeEvent = {
  type: "tools.probed",
  requestId: "probe-1",
  outcome: "invalid",
  // @ts-expect-error aucune requête n'est faite pour une adresse refusée
  transport: "http",
};

export const messageOnProbed: BridgeEvent = {
  type: "tools.probed",
  requestId: "probe-1",
  outcome: "not_mcp",
  // @ts-expect-error aucun texte libre : le site rédige lui-même ses phrases
  message: "404 Not Found",
};

export const stdioTransport: BridgeEvent = {
  type: "tools.probed",
  requestId: "probe-1",
  outcome: "open",
  // @ts-expect-error une adresse ne désigne jamais une commande locale
  transport: "stdio",
};

export const unknownOutcome: BridgeEvent = {
  type: "tools.probed",
  requestId: "probe-1",
  // @ts-expect-error issue fermée
  outcome: "maybe",
};

export const headersInProbe: AppCommand = {
  type: "tools.probe",
  requestId: "probe-1",
  url: "https://mcp.example.com/mcp",
  // @ts-expect-error la page n'envoie jamais d'en-tête ni de clé au serveur sondé
  headers: { Authorization: "Bearer x" },
};
