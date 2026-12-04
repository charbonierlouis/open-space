import { CheckTools } from "./check-tools";
import { LinkTool } from "./link-tool";
import type { BrowserInstaller } from "./ports/browser-installer";
import type { BrowserLocator } from "./ports/browser-locator";
import type { CredentialStore } from "./ports/credential-store";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { Hasher } from "./ports/hasher";
import type { LocalConsent } from "./ports/local-consent";
import type { Logger } from "./ports/logger";
import type { ProgramResolver } from "./ports/program-resolver";
import type { ToolApprovalRegistry } from "./ports/tool-approval-registry";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";
import { SelectSessionTools } from "./select-session-tools";
import { ToolHealth } from "./tool-health";
import { ToolInspector } from "./tool-inspector";
import { ToolRuntimeStatus } from "./tool-runtime-status";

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
}

/** Cas d'usage du contexte « Liaison des outils » câblés autour d'un état partagé. */
export interface ToolCore {
  inspector: ToolInspector;
  linkTool: LinkTool;
  checkTools: CheckTools;
  selectSessionTools: SelectSessionTools;
  runtimeStatus: ToolRuntimeStatus;
  health: ToolHealth;
  /** Refuse les demandes de liaison en cours (arrêt du bridge). */
  abort(): void;
}

/** Partie du cœur des outils dont dépend le cœur des sessions. */
export type SessionToolsPort = Pick<ToolCore, "selectSessionTools" | "runtimeStatus" | "health">;

export function createToolCore(deps: ToolCoreDeps): ToolCore {
  const { fs, hasher, resolver, registry, credentials, consent, publisher, logger } = deps;
  const { locator, installer } = deps;
  const health = new ToolHealth();
  const inspector = new ToolInspector({
    fs,
    hasher,
    resolver,
    registry,
    locator,
    pluginsRoot: deps.pluginsRoot,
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
  });
  return {
    inspector,
    linkTool,
    checkTools: new CheckTools(inspector, linkTool, health),
    selectSessionTools: new SelectSessionTools(inspector, credentials),
    runtimeStatus: new ToolRuntimeStatus({ credentials, publisher, health }),
    health,
    abort: () => linkTool.abort(),
  };
}
