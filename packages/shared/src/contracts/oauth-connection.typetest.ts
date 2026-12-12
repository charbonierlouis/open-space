/**
 * Tests de types de la connexion OAuth des connecteurs distants (#191, protocole v19) : statut
 * `connecting` (connexion en cours dans le navigateur de l'ordinateur), méthode de liaison
 * facultative de `tool.link` (`auto` ou `access_key`), version d'introduction négociée. Vérifiés par
 * le compilateur (`pnpm --filter @open-space/shared test`, qui lance `tsc --noEmit`). Un
 * `@ts-expect-error` inutile est lui-même une erreur : chaque forme interdite doit bien être
 * refusée. Ce fichier n'est exporté par aucun point d'entrée.
 */
import { TOOL_LINK_METHODS, TOOL_LINK_STATUSES, type ToolLinkMethod } from "../domain";
import type {
  MIN_PROTOCOL_VERSION,
  OAUTH_CONNECTION_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  REQUESTABLE_TOOLS_PROTOCOL_VERSION,
  ToolLinkStatus,
} from "../domain";
import type {
  AppCommand,
  AppCommandType,
  BridgeEvent,
  BridgeEventType,
  OAUTH_CONNECTION_PROTOCOL_VERSION as CONTRACT_OAUTH_CONNECTION_PROTOCOL_VERSION,
  SessionToolRef,
  ToolLinkReport,
} from "./protocol";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type ToolLink = Extract<AppCommand, { type: "tool.link" }>;
type ToolStatus = Extract<BridgeEvent, { type: "tool.status" }>;

export type OAuthConnectionContractTypeTests = [
  // Protocole v19 ou plus : ajout pur, négocié ; la plage reste ouverte aux pairs v12 à v18.
  Expect<
    Equal<
      Exclude<
        typeof PROTOCOL_VERSION,
        1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18
      >,
      typeof PROTOCOL_VERSION
    >
  >,
  Expect<Equal<typeof MIN_PROTOCOL_VERSION, 12>>,
  Expect<Equal<typeof OAUTH_CONNECTION_PROTOCOL_VERSION, 19>>,
  Expect<Equal<typeof CONTRACT_OAUTH_CONNECTION_PROTOCOL_VERSION, 19>>,
  Expect<Equal<typeof REQUESTABLE_TOOLS_PROTOCOL_VERSION, 18>>,
  // Nouveau statut : l'accord local est donné, la page de connexion du service est ouverte dans le
  // navigateur de l'ordinateur ; distinct de l'attente de l'accord local. `expired` existe déjà
  // (v8) : un jeton qui ne peut pas être renouvelé le réutilise.
  Expect<Equal<Extract<ToolLinkStatus, "connecting">, "connecting">>,
  Expect<Equal<Extract<ToolLinkStatus, "expired">, "expired">>,
  Expect<Equal<(typeof TOOL_LINK_STATUSES)[number], ToolLinkStatus>>,
  // Le statut voyage dans le rapport existant : aucun champ nouveau, jamais de secret, ni l'adresse
  // de la page d'autorisation (`state`, port et chemin de retour restent dans le bridge).
  Expect<Equal<keyof ToolLinkReport, "toolId" | "status" | "message">>,
  Expect<Equal<Omit<ToolStatus, "type">, ToolLinkReport>>,
  // Méthode de liaison : `auto` (connexion par le service si le serveur la propose, sinon comme
  // avant) ou `access_key` (clé saisie sur l'ordinateur, jamais OAuth). Facultative, absente = `auto`.
  Expect<Equal<ToolLinkMethod, "auto" | "access_key">>,
  Expect<Equal<(typeof TOOL_LINK_METHODS)[number], ToolLinkMethod>>,
  Expect<Equal<keyof ToolLink, "type" | "tool" | "method">>,
  Expect<Equal<ToolLink["method"], ToolLinkMethod | undefined>>,
  Expect<Equal<ToolLink["tool"], SessionToolRef>>,
  // Aucune commande ni événement nouveau en v19 : le déclencheur reste `tool.link`, le suivi
  // `tool.status` (la sonde `tools.probe` / `tools.probed` arrive en v20, #192).
  Expect<
    Equal<
      Extract<AppCommandType, `tool${string}`>,
      "tool.link" | "tools.check" | "tools.discover" | "tools.store_secrets" | "tools.probe"
    >
  >,
  Expect<
    Equal<
      Extract<BridgeEventType, `tool${string}`>,
      "tool.status" | "tools.checked" | "tools.discovered" | "tools.secrets_stored" | "tools.probed"
    >
  >,
];

const slack: SessionToolRef = {
  kind: "connector",
  id: "slack",
  name: "Slack",
  transport: "http",
  url: "https://mcp.slack.com/mcp",
};

export const oauthConnectionContractValues = {
  // Site v19 : « Connecter » en un clic, la méthode est déduite par le bridge.
  connect: { type: "tool.link", tool: slack } satisfies AppCommand,
  connectAuto: { type: "tool.link", tool: slack, method: "auto" } satisfies AppCommand,
  // Site v19 : « Avancé › Clé d'accès », jamais OAuth, la clé se saisit sur l'ordinateur.
  accessKey: { type: "tool.link", tool: slack, method: "access_key" } satisfies AppCommand,
  // Bridge v19 vers un site v19 : la page de connexion est ouverte dans le navigateur.
  connecting: {
    type: "tool.status",
    toolId: "slack",
    status: "connecting",
    message: "terminez la connexion dans votre navigateur",
  } satisfies BridgeEvent,
  // Bridge v19 vers un site v12 à v18 : même phase, rendue avec un statut que le site connaît.
  connectingLegacy: {
    type: "tool.status",
    toolId: "slack",
    status: "awaiting_local_approval",
    message: "terminez la connexion dans votre navigateur",
  } satisfies BridgeEvent,
  // Jeton refusé et renouvellement impossible : statut existant.
  expired: {
    type: "tool.status",
    toolId: "slack",
    status: "expired",
    message: "reconnectez ce connecteur",
  } satisfies BridgeEvent,
  methods: TOOL_LINK_METHODS,
  statuses: TOOL_LINK_STATUSES,
};

export const oauthMethod: AppCommand = {
  type: "tool.link",
  tool: slack,
  // @ts-expect-error la page ne choisit pas OAuth : le bridge le déduit du serveur (`auto`)
  method: "oauth",
};

export const tokenInCommand: AppCommand = {
  type: "tool.link",
  tool: slack,
  // @ts-expect-error aucune commande ne transporte de jeton ni de clé
  accessToken: "secret",
};

export const authorizationUrlInStatus: BridgeEvent = {
  type: "tool.status",
  toolId: "slack",
  status: "connecting",
  // @ts-expect-error l'adresse de la page d'autorisation (avec `state`) ne quitte pas le bridge
  authorizationUrl: "https://slack.com/oauth/authorize?state=x",
};
