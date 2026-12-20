import { CheckTools } from "./check-tools";
import { LinkTool } from "./link-tool";
import { ConnectToolWithOAuth } from "./connect-tool-with-oauth";
import type { BrowserInstaller } from "./ports/browser-installer";
import type { BrowserLocator } from "./ports/browser-locator";
import type { CredentialStore } from "./ports/credential-store";
import type { Clock } from "./ports/clock";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { Hasher } from "./ports/hasher";
import type { LocalConsent } from "./ports/local-consent";
import type { Logger } from "./ports/logger";
import type { LoopbackRedirectReceiver } from "./ports/loopback-redirect-receiver";
import type { McpAuthDiscovery } from "./ports/mcp-auth-discovery";
import type { OAuthClientRegistrar } from "./ports/oauth-client-registrar";
import type { OAuthSecrets } from "./ports/oauth-secrets";
import type { ProgramResolver } from "./ports/program-resolver";
import type { Scheduler } from "./ports/scheduler";
import type { SystemBrowserOpener } from "./ports/system-browser-opener";
import type { TokenExchanger } from "./ports/token-exchanger";
import type { ToolApprovalRegistry } from "./ports/tool-approval-registry";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";
import { RefreshOAuthCredentials } from "./refresh-oauth-credentials";
import { SelectSessionTools } from "./select-session-tools";
import { ToolHealth } from "./tool-health";
import { ToolInspector } from "./tool-inspector";
import { ToolRuntimeStatus } from "./tool-runtime-status";

/** Ports de la connexion OAuth des connecteurs distants (#191). */
export interface OAuthPorts {
  discovery: McpAuthDiscovery;
  registrar: OAuthClientRegistrar;
  receiver: LoopbackRedirectReceiver;
  browser: SystemBrowserOpener;
  tokens: TokenExchanger;
  secrets: OAuthSecrets;
}

export interface ToolCoreDeps {
  fs: WorkspaceFileSystem;
  hasher: Hasher;
  resolver: ProgramResolver;
  registry: ToolApprovalRegistry;
  credentials: CredentialStore;
  consent: LocalConsent;
  /** Navigateur utilisable (#120) et son téléchargement, après accord dans le terminal. */
  locator: BrowserLocator;
  installer: BrowserInstaller;
  publisher: DomainEventPublisher;
  logger: Logger;
  /** Dossier des plugins (`OPEN_SPACE_PLUGINS_ROOT`), chemin absolu. */
  pluginsRoot: string;
  /** Connexion OAuth des connecteurs distants (#191). */
  oauth: OAuthPorts;
  clock: Clock;
  scheduler: Scheduler;
}

/** Cas d'usage du contexte « Liaison des outils » câblés autour d'un état partagé. */
export interface ToolCore {
  inspector: ToolInspector;
  linkTool: LinkTool;
  checkTools: CheckTools;
  selectSessionTools: SelectSessionTools;
  runtimeStatus: ToolRuntimeStatus;
  /** Renouvellement des jetons OAuth avant une session (#191). */
  oauthRenewal: RefreshOAuthCredentials;
  health: ToolHealth;
  /** Refuse les demandes de liaison en cours (arrêt du bridge). */
  abort(): void;
}

/** Partie du cœur des outils dont dépend le cœur des sessions. */
export type SessionToolsPort = Pick<
  ToolCore,
  "selectSessionTools" | "runtimeStatus" | "oauthRenewal" | "health"
>;

export function createToolCore(deps: ToolCoreDeps): ToolCore {
  const { fs, hasher, resolver, registry, credentials, consent, publisher, logger } = deps;
  const { locator, installer, oauth, clock, scheduler } = deps;
  const health = new ToolHealth();
  const inspector = new ToolInspector({
    fs,
    hasher,
    resolver,
    registry,
    locator,
    pluginsRoot: deps.pluginsRoot,
  });
  const connectWithOAuth = new ConnectToolWithOAuth({
    ...oauth,
    consent,
    credentials,
    clock,
    scheduler,
    logger,
  });
  const oauthRenewal = new RefreshOAuthCredentials({
    credentials,
    tokens: oauth.tokens,
    clock,
    publisher,
    health,
    logger,
  });
  const linkTool = new LinkTool({
    inspector,
    registry,
    credentials,
    consent,
    publisher,
    logger,
    health,
    locator,
    installer,
    oauth: connectWithOAuth,
  });
  return {
    inspector,
    linkTool,
    checkTools: new CheckTools(inspector, linkTool, health),
    selectSessionTools: new SelectSessionTools(inspector, credentials),
    runtimeStatus: new ToolRuntimeStatus({
      credentials,
      publisher,
      health,
      renewal: oauthRenewal,
      logger,
    }),
    oauthRenewal,
    health,
    abort: () => {
      linkTool.abort();
      oauthRenewal.abort();
    },
  };
}
