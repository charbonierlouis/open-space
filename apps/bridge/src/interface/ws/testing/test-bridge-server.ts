import { composeBridge, type ComposeBridgeOptions } from "../../../composition";
import type { BridgeConfig } from "../../../infrastructure/config/load-config";
import {
  FakeBrowserDriver,
  FakeBrowserInstaller,
  FakeBrowserLocator,
} from "../../../testing/fake-browser-ports";
import {
  FakeHasher,
  FakeLocalConsent,
  FakeProgramResolver,
  FakeToolApprovalRegistry,
} from "../../../testing/fake-tool-ports";
import {
  FakeClaudeConnectorCatalog,
  FakeClaudeConnectorLogin,
  FakeClaudeMcpCli,
} from "../../../testing/fake-claude-connector-ports";
import { FakeClaudeConfigReader } from "../../../testing/fake-claude-config-reader";
import { FakeClaudeUsageSource } from "../../../testing/fake-claude-usage-source";
import { FakeFileRevealer } from "../../../testing/fake-deliverable-ports";
import type { BridgeServer } from "../bridge-server";

/**
 * Serveur du bridge complet pour les tests de bout en bout : la vraie racine de composition, SDK
 * simulable via `queryFn`. Les adapters des outils et du navigateur sont des doubles en mémoire par défaut : un test
 * ne lit ni n'écrit jamais le dossier personnel, le trousseau ou le terminal de l'exécutant.
 */
export function createTestBridgeServer(
  config: BridgeConfig,
  options: ComposeBridgeOptions = {},
): Promise<BridgeServer> {
  const locator = new FakeBrowserLocator(null);
  return composeBridge(config, {
    ...options,
    // Jamais de purge du vrai dossier temporaire du système (#209).
    skillTempDirectory: options.skillTempDirectory ?? null,
    // Jamais une vraie CLI Claude pour lire l'utilisation (#15).
    usageSource: options.usageSource ?? new FakeClaudeUsageSource(),
    // Jamais les vrais fichiers de configuration de Claude du dossier personnel (#148).
    claudeConfig: options.claudeConfig ?? new FakeClaudeConfigReader(),
    // Jamais la vraie politique de la machine (#290, D3) : état fixe, mode « user », aucun plugin.
    userMcp: options.userMcp ?? {
      ensureFresh: () => Promise.resolve(),
      snapshot: () => ({ mode: "user", plugins: [] }),
    },
    // Jamais la vraie CLI Claude ni un vrai terminal de connexion (#290).
    connectors: {
      catalog: new FakeClaudeConnectorCatalog(),
      cli: new FakeClaudeMcpCli(),
      login: new FakeClaudeConnectorLogin(),
      ...options.connectors,
    },
    // Jamais le vrai explorateur de fichiers.
    revealer: options.revealer ?? new FakeFileRevealer(),
    // Jamais le vrai navigateur ni un vrai téléchargement.
    browser: {
      locator,
      installer: new FakeBrowserInstaller(locator),
      driver: new FakeBrowserDriver(),
      ...options.browser,
    },
    tools: {
      hasher: new FakeHasher(),
      resolver: new FakeProgramResolver({ npx: "/usr/bin/npx" }),
      registry: new FakeToolApprovalRegistry(),
      consent: new FakeLocalConsent(),
      ...options.tools,
    },
  });
}
