import { ChatWithAgent } from "./application/chat-with-agent";
import { ClaudeAgentChatResponder } from "./infrastructure/claude-sdk/claude-agent-chat-responder";
// Racine de composition du bridge : seul endroit qui connaît tous les adapters. Construit le disque,
// l'horloge, les minuteries, les secrets, le journal, le SDK Claude, le cœur (cas d'usage), le
// publieur d'événements et le serveur WebSocket. Utilisée par `index.ts` et par les tests de bout
// en bout, qui n'y substituent que `queryFn` (le SDK) et la destination du journal.
import { homedir } from "node:os";
import path from "node:path";
import { neutralizeControlCharacters } from "./domain/text/neutralize";
import { ClaudeAuthStatus } from "./application/claude-auth-status";
import { CheckClaudeSignIn, type ClaudeSignInCheck } from "./application/check-claude-sign-in";
import { CheckModels } from "./application/check-models";
import type { LaunchMode } from "@open-space/shared/domain";
import type { BridgeUpdater } from "./application/ports/bridge-updater";
import { UpdateBridge } from "./application/update-bridge";
import type { ClaudeAccountProbe } from "./application/ports/claude-account-probe";
import type { ClaudeUsageSource } from "./application/ports/claude-usage-source";
import { ClaudeUsageApiSource } from "./infrastructure/claude-sdk/claude-usage-source";
import { ChatWithCeo } from "./application/chat-with-ceo";
import { DecideCeo } from "./application/decide-ceo";
import { AuthenticateConnection } from "./application/authenticate-connection";
import { ListProjects } from "./application/list-projects";
import { ReadDeliverable } from "./application/read-deliverable";
import { RevealDeliverable } from "./application/reveal-deliverable";
import type { FileRevealer } from "./application/ports/file-revealer";
import { IssueLinkCode } from "./application/issue-link-code";
import { RotatePairingCode } from "./application/rotate-pairing-code";
import type { PairingCodeDisplay } from "./application/ports/pairing-code-display";
import { PairingDesk } from "./domain/connection/pairing-desk";
import { ConsolePairingCodeDisplay } from "./interface/cli/console-pairing-code-display";
import {
  FINISH_RETENTION_MS,
  MAX_BROWSER_FRAME_DATA_LENGTH,
  MAX_BROWSER_FRAMES_PER_SECOND,
  MAX_REPLAYED_FINISHES,
} from "@open-space/shared/contracts";
import type { BrowserDriver } from "./application/ports/browser-driver";
import type { BrowserInstaller } from "./application/ports/browser-installer";
import type { BrowserLocator } from "./application/ports/browser-locator";
import type { Clock } from "./application/ports/clock";
import type { ModelCatalog } from "./application/ports/model-catalog";
import type { Hasher } from "./application/ports/hasher";
import type { LocalConsent } from "./application/ports/local-consent";
import type { ProgramResolver } from "./application/ports/program-resolver";
import type { ConnectorTrustRegistry } from "./application/ports/connector-trust-registry";
import type { ToolApprovalRegistry } from "./application/ports/tool-approval-registry";
import { createToolCore } from "./application/tool-core";
import { AddConnector } from "./application/add-connector";
import { ListConnectors } from "./application/list-connectors";
import { LoginConnector } from "./application/login-connector";
import { RemoveConnector } from "./application/remove-connector";
import { TrustConnector } from "./application/trust-connector";
import { SequentialConsent } from "./application/sequential-consent";
import type { ClaudeConnectorCatalog } from "./application/ports/claude-connector-catalog";
import type { ClaudeConnectorLogin } from "./application/ports/claude-connector-login";
import type { ClaudeMcpCli } from "./application/ports/claude-mcp-cli";
import { ClaudeSdkConnectorCatalog } from "./infrastructure/claude-sdk/claude-connector-catalog";
import { ClaudeCodeMcpCli } from "./infrastructure/system/claude-mcp-cli";
import type { UserMcpState } from "./infrastructure/claude-sdk/user-mcp-options";
import { UserMcpPolicy } from "./infrastructure/claude-sdk/user-mcp-policy";
import { TerminalClaudeConnectorLogin } from "./infrastructure/system/terminal-claude-connector-login";
import { DiscoverDesktopConnectors } from "./application/discover-desktop-connectors";
import { ImportDesktopConnector } from "./application/import-desktop-connector";
import { createDiscoveryCore } from "./application/discovery-core";
import type { ClaudeConfigReader } from "./application/ports/claude-config-reader";
import { locateClaudeConfig } from "./infrastructure/claude-config/claude-config-locations";
import { FileClaudeConfigReader } from "./infrastructure/claude-config/file-claude-config-reader";
import { CryptoDiscoveryEntryIds } from "./infrastructure/system/crypto-discovery-entry-ids";
import type { Logger } from "./application/ports/logger";
import type { PairingSecrets } from "./application/ports/pairing-secrets";
import type { Scheduler } from "./application/ports/scheduler";
import { createSessionCore } from "./application/session-core";
import { ClaudeCeoChatResponder } from "./infrastructure/claude-sdk/claude-ceo-chat-responder";
import { ClaudeCeoDecider } from "./infrastructure/claude-sdk/claude-ceo-decider";
import { ClaudeModelCatalog } from "./infrastructure/claude-sdk/claude-model-catalog";
import { StartClaudeLogin } from "./application/start-claude-login";
import type { ClaudeLogin } from "./application/ports/claude-login";
import {
  resolveFromSdk,
  resolveLoginBinary,
} from "./infrastructure/claude-sdk/claude-binary-locator";
import { TerminalClaudeLogin } from "./infrastructure/system/terminal-claude-login";
import {
  ClaudeAgentSessionLauncher,
  type QueryFn,
} from "./infrastructure/claude-sdk/claude-agent-session-launcher";
import type { BridgeConfig } from "./infrastructure/config/load-config";
import { FsBrowserLocator } from "./infrastructure/browser/fs-browser-locator";
import { PlaywrightBrowserDriver } from "./infrastructure/browser/playwright-browser-driver";
import { PlaywrightBrowserInstaller } from "./infrastructure/browser/playwright-browser-installer";
import { EsbuildComponentCompiler } from "./infrastructure/esbuild/esbuild-component-compiler";
import { NodeWorkspaceFileSystem } from "./infrastructure/fs/node-workspace-file-system";
import { purgeOrphanSkillPlugins } from "./infrastructure/claude-sdk/workspace-skills-plugin";
import { NodeWorkspaceSkillReader } from "./infrastructure/fs/node-workspace-skill-reader";
import { NodeHasher } from "./infrastructure/system/node-hasher";
import { SystemFileRevealer } from "./infrastructure/system/system-file-revealer";
import { FileConnectorTrustRegistry } from "./infrastructure/tools/file-connector-trust-registry";
import { FileToolApprovalRegistry } from "./infrastructure/tools/file-tool-approval-registry";
import { PathProgramResolver } from "./infrastructure/tools/path-program-resolver";
import { TerminalLocalConsent } from "./interface/cli/terminal-local-consent";
import { ConsoleLogger } from "./infrastructure/system/console-logger";
import { CryptoIdGenerator } from "./infrastructure/system/crypto-id-generator";
import { CryptoPairingSecrets } from "./infrastructure/system/crypto-pairing-secrets";
import { NodeScheduler } from "./infrastructure/system/node-scheduler";
import { SystemClock } from "./infrastructure/system/system-clock";
import { formatEventLog } from "./interface/log/event-log";
import { ServerBrowserFrameChannel } from "./interface/ws/browser-frame-channel";
import { ConnectionBrowserAudience } from "./interface/ws/connection-browser-audience";
import { BridgeEventPublisher } from "./interface/ws/bridge-event-publisher";
import { createBridgeServer, type BridgeServer } from "./interface/ws/bridge-server";
import { CommandDispatcher } from "./interface/ws/command-dispatcher";

/** Adapters de la liaison des outils (#117) : tous remplaçables par des doubles dans les tests. */
export interface ToolAdapters {
  hasher: Hasher;
  resolver: ProgramResolver;
  registry: ToolApprovalRegistry;
  consent: LocalConsent;
}

/** Adapters des connecteurs Claude Code (#290) : tous remplaçables par des doubles dans les tests. */
export interface ConnectorAdapters {
  /** Lecture de la liste (SDK, `mcpServerStatus()`). */
  catalog: ClaudeConnectorCatalog;
  /** `claude mcp add-json` / `claude mcp remove`. */
  cli: ClaudeMcpCli;
  /** Terminal qui exécute `claude mcp login`. */
  login: ClaudeConnectorLogin;
  /** Connecteurs autorisés automatiquement (#296) : `connector-trust.json` (0600) dans `config.dataDir`. */
  trust: ConnectorTrustRegistry;
}

/** Adapters du navigateur piloté (#120) : tous remplaçables par des doubles dans les tests. */
export interface BrowserAdapters {
  locator: BrowserLocator;
  installer: BrowserInstaller;
  /** Pilote du navigateur lancé (un processus par session d'agent). */
  driver: BrowserDriver;
}

/** Dossier des navigateurs téléchargés par le bridge, dans `config.dataDir`. */
export const BROWSERS_DIRNAME = "browsers";

/** Substitutions possibles à la composition (tests de bout en bout) ; tout est optionnel. */
export interface ComposeBridgeOptions {
  /** Remplace `query()` du SDK Claude Agent. */
  queryFn?: QueryFn;
  /** Remplace le catalogue de modèles du SDK (`startup()`), pour les tests de bout en bout. */
  modelCatalog?: ModelCatalog;
  /** Remplace la lecture du compte Claude (`startup()`), pour les tests (#157). */
  claudeAccountProbe?: ClaudeAccountProbe;
  /** Remplace l'ouverture du terminal de connexion à Claude (#216), pour les tests : jamais un vrai terminal. */
  claudeLogin?: ClaudeLogin;
  /**
   * Remplace la lecture de l'utilisation de Claude hors tâche (API `/usage` du SDK, #15), pour les
   * tests : jamais une vraie CLI.
   */
  usageSource?: ClaudeUsageSource;
  /**
   * Dossier temporaire où purger les plugins de skills orphelins au démarrage (#209) : celui du
   * système par défaut ; `null` désactive la purge (tests). Seuls les dossiers d'un bridge mort sont
   * supprimés.
   */
  skillTempDirectory?: string | null;
  /** Destination des lignes du journal d'événements (journal console par défaut). */
  log?: (line: string) => void;
  logger?: Logger;
  pairingSecrets?: PairingSecrets;
  clock?: Clock;
  scheduler?: Scheduler;
  /** Affichage du code d'appairage (terminal par défaut). */
  pairingDisplay?: PairingCodeDisplay;
  /**
   * Adapters des outils. Par défaut : fichier `0600` des autorisations dans `config.dataDir`, `PATH`
   * du processus, consentement dans le terminal. Les tests de bout en bout y substituent des doubles :
   * jamais le vrai dossier personnel.
   */
  tools?: Partial<ToolAdapters>;
  /**
   * Adapters des connecteurs Claude Code (#290). Par défaut : le SDK pour la liste, la CLI `claude mcp`
   * pour l'ajout et le retrait, un vrai terminal pour la connexion. Les tests y substituent des
   * doubles : jamais la vraie CLI ni un vrai terminal.
   */
  connectors?: Partial<ConnectorAdapters>;
  /**
   * Politique des réglages `user` des sessions (#290, D3) : verrous gérés en vigueur ou repli isolé.
   * Par défaut : lue auprès du SDK (`resolveSettings`) au démarrage puis périodiquement ; les tests y
   * substituent un état fixe : jamais la vraie politique de la machine.
   */
  userMcp?: UserMcpState;
  /**
   * Lecteur des plugins installés dans Claude Code (#148), EN LECTURE SEULE. Par défaut : le registre
   * des plugins du dossier personnel. Les tests y substituent un double : jamais
   * le vrai dossier personnel.
   */
  claudeConfig?: ClaudeConfigReader;
  /**
   * Adapters du navigateur. Par défaut : recherche de Chrome, d'Edge ou du Chromium téléchargé dans
   * `config.dataDir/browsers`, et téléchargement par `playwright-core`. Les tests y substituent des
   * doubles : jamais le vrai navigateur de la machine ni un vrai téléchargement.
   */
  browser?: Partial<BrowserAdapters>;
  /**
   * Explorateur de fichiers (« Voir dans le dossier », #124). Par défaut, celui du système ; les tests
   * y substituent un double : jamais une vraie fenêtre.
   */
  revealer?: FileRevealer;
  /**
   * Mode de lancement annoncé au site (`bridge.hello`, refus) : `cli` par défaut ; la coque de
   * bureau passe `desktop`.
   */
  launchMode?: LaunchMode;
  /**
   * Programme de mise à jour de l'assistant (#155), fourni par la coque de bureau ; absent (ligne
   * de commande), `bridge.update` répond `unsupported`.
   */
  updater?: BridgeUpdater;
  /** Session Claude expirée (authentification refusée par le SDK) : la coque propose de se reconnecter. */
  onAuthenticationExpired?: () => void;
  /**
   * Reçoit, une fois assemblé, l'émetteur de codes de lien (#80) : réservé à la coque de bureau, qui
   * le transmet à la page par l'URL de lien. Le CLI ne l'utilise pas.
   */
  onLinkCodeIssuer?: (issue: () => ReturnType<IssueLinkCode["execute"]>) => void;
  /**
   * Reçoit, une fois assemblé, le contrôle de la session Claude (#157) : réservé à la coque de bureau,
   * qui le lance au démarrage puis périodiquement. Le CLI ne l'utilise pas.
   */
  onClaudeSignInChecker?: (check: () => Promise<ClaudeSignInCheck>) => void;
  /**
   * Reçoit, une fois assemblé, la lecture du nombre d'agents au travail (#81) : réservé à la coque
   * de bureau, qui ne redémarre jamais pour une mise à jour pendant qu'un agent travaille.
   */
  onRunningAgentsReader?: (read: () => number) => void;
  /** Nombre de pages reliées (connexions authentifiées), à chaque changement. */
  onLinkedConnectionsChange?: (count: number) => void;
  /** Appelée quand le serveur écoute, avant l'émission du premier code (bannière du terminal). */
  onListening?: (server: BridgeServer) => void;
}

/**
 * Assemble et démarre le bridge. `config.workspaceRoot` doit déjà être résolu
 * (`resolveWorkspaceRoot`). Les sessions d'agents appartiennent au bridge, pas à une connexion :
 * elles survivent aux déconnexions et leurs événements sont journalisés puis diffusés à toutes les
 * connexions authentifiées (le serveur n'existe qu'après le cœur, d'où la référence tardive).
 */
export async function composeBridge(
  config: BridgeConfig,
  options: ComposeBridgeOptions = {},
): Promise<BridgeServer> {
  const logger = options.logger ?? new ConsoleLogger();
  const rawLog = options.log ?? ((line: string) => logger.info(line));
  // Toute ligne de journal est neutralisée (aucune séquence de contrôle ne réécrit le terminal).
  const log = (line: string) => rawLog(neutralizeControlCharacters(line));
  const pairingSecrets = options.pairingSecrets ?? new CryptoPairingSecrets();
  const clock = options.clock ?? new SystemClock();
  const scheduler = options.scheduler ?? new NodeScheduler();
  // Binaire Claude imposé par la configuration (app de bureau empaquetée, #81), sinon celui du SDK.
  const claude =
    config.claudeExecutable === undefined ? {} : { claudeExecutable: config.claudeExecutable };
  // Plugins de skills laissés par un bridge interrompu : purgés avant de servir (#209).
  const purged =
    options.skillTempDirectory === null ? 0 : purgeOrphanSkillPlugins(options.skillTempDirectory);
  if (purged > 0) log(`[skills] ${purged} dossier(s) temporaire(s) orphelin(s) supprimé(s)`);
  const live: { server?: BridgeServer } = {};
  const desk = new PairingDesk();
  const rotation = new RotatePairingCode({
    desk,
    secrets: pairingSecrets,
    display:
      options.pairingDisplay ??
      // Sortie standard du terminal, volontairement hors `Logger` (le code ne doit jamais y passer).
      new ConsolePairingCodeDisplay({ now: () => clock.now() }),
    clock,
    scheduler,
  });

  const linkCodes = new IssueLinkCode({ desk, secrets: pairingSecrets, clock });
  options.onLinkCodeIssuer?.(() => linkCodes.execute());
  // Une seule instance : coque (#157) et pages (`claude.check`, #163) partagent le dédoublonnage.
  const accountProbe =
    options.claudeAccountProbe ?? new ClaudeModelCatalog(undefined, undefined, claude);
  // Authentification refusée retenue (#216) : alimentée par les tâches et le CEO, lue par le contrôle.
  const authStatus = new ClaudeAuthStatus(accountProbe, logger);
  const checkClaudeSignIn = new CheckClaudeSignIn(accountProbe, logger, authStatus);
  options.onClaudeSignInChecker?.(() => checkClaudeSignIn.execute());
  // Connexion à Claude depuis le site (#216) : `/login` du binaire configuré, sinon celui du SDK.
  const startClaudeLogin = new StartClaudeLogin({
    login:
      options.claudeLogin ??
      new TerminalClaudeLogin({
        platform: process.platform,
        resolveBinary: () =>
          resolveLoginBinary({
            ...(config.claudeExecutable === undefined
              ? {}
              : { configured: config.claudeExecutable }),
            platform: process.platform,
            arch: process.arch,
            resolve: resolveFromSdk,
          }),
      }),
    clock,
    logger,
  });

  const fs = new NodeWorkspaceFileSystem();
  // Registre des plugins installés de Claude Code : lecture seule (découverte #148 et neutralisation
  // des plugins activés par l'utilisateur dans les sessions, #290).
  const claudeConfigReader: ClaudeConfigReader =
    options.claudeConfig ??
    new FileClaudeConfigReader({
      fs,
      locations: locateClaudeConfig({
        home: homedir(),
        env: process.env,
        platform: process.platform,
      }),
      logger,
    });
  // Politique des réglages `user` (#290, D3) : lue avant d'écouter, pour que la première session
  // sache déjà si les verrous gérés sont en vigueur (isolée tant que ce n'est pas établi).
  const userMcpPolicy = new UserMcpPolicy({
    installedPlugins: async () => {
      const reading = await claudeConfigReader.readInstalledPlugins({ maxBytes: 1_000_000 });
      return reading.state === "ok"
        ? {
            state: "ok" as const,
            value: reading.value.map((install) => ({
              id: install.plugin,
              installPath: install.installPath,
            })),
          }
        : { state: reading.state };
    },
    log,
  });
  const userMcp: UserMcpState = options.userMcp ?? userMcpPolicy;
  if (options.userMcp === undefined) await userMcpPolicy.ensureFresh();
  const publisher = new BridgeEventPublisher((event) => {
    const line = formatEventLog(event);
    if (line) log(line);
    live.server?.broadcast(event);
  }, logger);
  // Décision du CEO : hors du pool de sessions (ne consomme pas de capacité, absente du snapshot).
  const decideCeo = new DecideCeo({
    decider: new ClaudeCeoDecider(options.queryFn, claude),
    publisher,
    scheduler,
    logger,
    authHealth: authStatus,
  });
  // Discussion avec le CEO (#126) : hors pool, hors snapshot et indépendante de la décision ; les
  // événements ne vont qu'à l'émetteur (jamais par le publisher de diffusion).
  const chatWithCeo = new ChatWithCeo({
    responder: new ClaudeCeoChatResponder(options.queryFn, claude),
    scheduler,
    logger,
    authHealth: authStatus,
  });
  // Discussion avec un agent (#329) : lecture seule, hors pool et hors snapshot.
  const chatWithAgent = new ChatWithAgent({
    responder: new ClaudeAgentChatResponder(options.queryFn, claude),
    scheduler,
    logger,
    fs,
    workspaceRoot: config.workspaceRoot,
    authHealth: authStatus,
  });
  const toolAdapters: ToolAdapters = {
    hasher: options.tools?.hasher ?? new NodeHasher(),
    resolver: options.tools?.resolver ?? new PathProgramResolver(),
    registry:
      options.tools?.registry ??
      new FileToolApprovalRegistry(path.join(config.dataDir, "approvals.json")),
    // Une seule invite à la fois dans le terminal : liaison, ajout et retrait partagent la file.
    consent: new SequentialConsent(options.tools?.consent ?? new TerminalLocalConsent()),
  };
  // Binaire Claude : celui de la configuration (app de bureau), sinon celui du SDK.
  const resolveClaudeBinary = () =>
    resolveLoginBinary({
      ...(config.claudeExecutable === undefined ? {} : { configured: config.claudeExecutable }),
      platform: process.platform,
      arch: process.arch,
      resolve: resolveFromSdk,
    });
  const connectorAdapters: ConnectorAdapters = {
    catalog:
      options.connectors?.catalog ??
      new ClaudeSdkConnectorCatalog(undefined, undefined, { ...claude, userMcp }),
    cli:
      options.connectors?.cli ??
      new ClaudeCodeMcpCli({ resolveBinary: resolveClaudeBinary, logger }),
    login:
      options.connectors?.login ??
      new TerminalClaudeConnectorLogin({
        platform: process.platform,
        resolveBinary: resolveClaudeBinary,
      }),
    trust:
      options.connectors?.trust ??
      new FileConnectorTrustRegistry(path.join(config.dataDir, "connector-trust.json")),
  };
  // Liste des connecteurs (#290) : mémoire commune de l'ajout, de la connexion et du retrait ; une
  // liste qui change est diffusée à toutes les connexions.
  const listConnectors = new ListConnectors({
    catalog: connectorAdapters.catalog,
    publisher,
    logger,
    trust: connectorAdapters.trust,
  });
  const addConnector = new AddConnector({
    list: listConnectors,
    cli: connectorAdapters.cli,
    consent: toolAdapters.consent,
    resolver: toolAdapters.resolver,
    logger,
  });
  const removeConnector = new RemoveConnector({
    list: listConnectors,
    cli: connectorAdapters.cli,
    consent: toolAdapters.consent,
    logger,
    trust: connectorAdapters.trust,
  });
  // Autorisation automatique (#297) : activée après accord LOCAL (même file que l'ajout et le retrait).
  const trustConnector = new TrustConnector({
    list: listConnectors,
    registry: connectorAdapters.trust,
    consent: toolAdapters.consent,
    logger,
  });
  const loginConnector = new LoginConnector({
    list: listConnectors,
    login: connectorAdapters.login,
    clock,
    scheduler,
    logger,
  });
  const browsersDir = path.join(config.dataDir, BROWSERS_DIRNAME);
  const browserAdapters: BrowserAdapters = {
    locator: options.browser?.locator ?? new FsBrowserLocator({ browsersDir }),
    installer:
      options.browser?.installer ?? new PlaywrightBrowserInstaller({ directory: browsersDir }),
    driver: options.browser?.driver ?? new PlaywrightBrowserDriver(),
  };
  // Spectateurs du navigateur : une liste par connexion, vidée à sa fermeture.
  const audience = new ConnectionBrowserAudience();
  const tools = createToolCore({
    ...toolAdapters,
    ...browserAdapters,
    fs,
    publisher,
    logger,
    pluginsRoot: config.pluginsRoot,
  });
  const listProjects = new ListProjects(fs, config.workspaceRoot, logger);
  // Découverte des plugins déjà installés dans Claude (#148) : lecture seule.
  const discovery = createDiscoveryCore({
    reader: claudeConfigReader,
    fs,
    ids: new CryptoDiscoveryEntryIds(),
    logger,
    pluginsRoot: config.pluginsRoot,
  });
  // Import des connecteurs de Claude Desktop (#358) : lecture seule du fichier de Claude Desktop, accord
  // LOCAL dans la MÊME file que l'ajout, le retrait, la liaison et la confiance (une invite à la fois).
  const discoverClaudeDesktop = new DiscoverDesktopConnectors({
    reader: claudeConfigReader,
    list: listConnectors,
    hasher: toolAdapters.hasher,
    ids: new CryptoDiscoveryEntryIds(),
    logger,
  });
  const importDesktopConnector = new ImportDesktopConnector({
    discover: discoverClaudeDesktop,
    list: listConnectors,
    cli: connectorAdapters.cli,
    consent: toolAdapters.consent,
    resolver: toolAdapters.resolver,
    logger,
    ...(process.env.ComSpec === undefined ? {} : { comSpec: process.env.ComSpec }),
  });
  const core = createSessionCore({
    authHealth: authStatus,
    tools,
    connectors: listConnectors,
    connectorTrust: connectorAdapters.trust,
    browser: {
      driver: browserAdapters.driver,
      audience,
      frameLimits: {
        maxPerSecond: MAX_BROWSER_FRAMES_PER_SECOND,
        maxDataLength: MAX_BROWSER_FRAME_DATA_LENGTH,
      },
      // Images du navigateur : adressées à une connexion précise (le serveur n'existe qu'après le cœur).
      frames: new ServerBrowserFrameChannel({
        sendTo: (connectionId, event) => live.server?.sendTo(connectionId, event),
        isCongested: (connectionId) => live.server?.isCongested(connectionId) ?? true,
      }),
    },
    logger,
    launcher: new ClaudeAgentSessionLauncher(options.queryFn, {
      ...claude,
      log,
      userMcp: () => userMcp.snapshot(),
      ...(options.onAuthenticationExpired
        ? { onAuthenticationFailed: options.onAuthenticationExpired }
        : {}),
    }),
    usageSource: options.usageSource ?? new ClaudeUsageApiSource(undefined, undefined, claude),
    fs,
    skills: new NodeWorkspaceSkillReader(),
    clock,
    scheduler,
    ids: new CryptoIdGenerator(),
    publisher,
    // Connexions de version suffisante : destinataires des actions d'organisation des agents (#212, #213).
    agentActionAudience: {
      connections: (min) => live.server?.agentActionConnections(min) ?? [],
    },
    workspaceRoot: config.workspaceRoot,
    maxConcurrentAgents: config.maxConcurrentAgents,
    finishedLog: { maxEntries: MAX_REPLAYED_FINISHES, retentionMs: FINISH_RETENTION_MS },
  });
  // Agents au travail pour la coque (#81) : sessions actives, sessions interrompues dont le
  // sous-processus tourne encore, décision du CEO en cours et discussions avec le CEO (des sessions Claude).
  options.onRunningAgentsReader?.(
    () =>
      // Une tâche en pause serait perdue par un redémarrage : elle compte (#422).
      core.activeCount +
      core.pausedCount +
      core.stoppingCount +
      (decideCeo.busy ? 1 : 0) +
      chatWithCeo.activeCount +
      chatWithAgent.activeCount,
  );
  // Livrables (#124) : lecture confinée au projet et « Voir dans le dossier » ; compilation locale
  // des composants React (#153).
  const launchMode: LaunchMode = options.launchMode ?? "cli";
  const readDeliverable = new ReadDeliverable({
    fs,
    workspaceRoot: config.workspaceRoot,
    logger,
    compiler: new EsbuildComponentCompiler(),
  });
  const revealDeliverable = new RevealDeliverable({
    fs,
    workspaceRoot: config.workspaceRoot,
    revealer: options.revealer ?? new SystemFileRevealer(),
    logger,
  });
  const dispatcher = new CommandDispatcher({
    logger,
    ...core,
    linkTool: tools.linkTool,
    checkTools: tools.checkTools,
    checkModels: new CheckModels(
      options.modelCatalog ?? new ClaudeModelCatalog(undefined, undefined, claude),
      clock,
      logger,
    ),
    checkClaudeSignIn,
    startClaudeLogin,
    // Navigateur piloté (#120) : l'arrêt, les spectateurs et leur registre par connexion.
    stopBrowser: core.stopBrowser,
    watchBrowser: core.watchBrowser,
    unwatchBrowser: core.unwatchBrowser,
    takeOverBrowser: core.takeOverBrowser,
    resumeBrowser: core.resumeBrowser,
    listProjects,
    discoverTools: discovery.discover,
    listConnectors,
    addConnector,
    loginConnector,
    removeConnector,
    trustConnector,
    discoverClaudeDesktop,
    importDesktopConnector,
    readDeliverable,
    revealDeliverable,
    decideCeo,
    chatWithCeo,
    chatWithAgent,
    updateBridge: new UpdateBridge({
      updater: options.updater,
      launchMode,
      runningAgents: () => core.activeCount,
      logger,
    }),
  });
  live.server = await createBridgeServer(config, {
    authenticate: new AuthenticateConnection(
      pairingSecrets,
      core.snapshotSessions,
      core.replayPendingPermissions,
      { desk, rotation, clock },
      core.usage,
      core.agentActions,
    ),
    dispatcher,
    launchMode,
    pairingSecrets,
    logger,
    scheduler,
    clock,
    ...(options.onLinkedConnectionsChange
      ? { linkedConnectionsChanged: options.onLinkedConnectionsChange }
      : {}),
    connectionClosed: (connectionId) => {
      // La connexion ne regarde plus rien ; la capture s'arrête si personne d'autre ne regarde.
      core.releaseBrowserWatcher.execute(connectionId);
      // Lecture et ouverture de livrable en cours : abandonnées avec la connexion.
      readDeliverable.release(connectionId);
      revealDeliverable.release(connectionId);
      // Réponse du CEO en cours : la session s'arrête sans rien émettre (#126).
      chatWithCeo.release(connectionId);
      chatWithAgent.release(connectionId);
      // Action d'organisation en attente : cette connexion n'est plus attendue (#212).
      core.agentActions.connectionClosed(connectionId);
      // Découverte Claude Desktop en cours de cette connexion (#358).
      dispatcher.release(connectionId);
    },
    shutdown: () => {
      rotation.stop();
      // Minuterie de remise à zéro de l'utilisation de Claude (#15).
      core.usage.stop();
      decideCeo.abort();
      chatWithCeo.abort();
      chatWithAgent.abort();
      // Les demandes de liaison, d'ajout et de retrait affichées sur l'ordinateur sont refusées.
      tools.abort();
      addConnector.abort();
      removeConnector.abort();
      trustConnector.abort();
      importDesktopConnector.abort();
      return core.shutdown.execute();
    },
  });
  options.onListening?.(live.server);
  rotation.start();
  // Utilisation de Claude (#15) : première lecture au démarrage, sans attendre une tâche ni un site.
  void core.usage.refresh();
  return live.server;
}
