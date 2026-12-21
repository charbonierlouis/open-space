import { ListConnectors } from "../application/list-connectors";
import { DiscoverDesktopConnectors } from "../application/discover-desktop-connectors";
import { ImportDesktopConnector } from "../application/import-desktop-connector";
import type { RawMcpServer } from "../domain/connectors/connector-catalog";
import type { DesktopDeclaration } from "../domain/connectors/desktop/parse-desktop-config";
import { FakeClaudeConfigReader, FakeDiscoveryEntryIds } from "./fake-claude-config-reader";
import { FakeClaudeConnectorCatalog, FakeClaudeMcpCli } from "./fake-claude-connector-ports";
import { FakeLogger } from "./fake-logger";
import { FakeHasher, FakeLocalConsent, FakeProgramResolver } from "./fake-tool-ports";
import { RecordingEventPublisher } from "./recording-event-publisher";

export const COM_SPEC = "C:\\Windows\\System32\\cmd.exe";
export const ORIGIN = "https://open-space.example";

/** Déclaration d'un serveur de Claude Desktop (stdio, chemin absolu) ; `over` change ce qu'il faut. */
export const desktopServer = (
  name: string,
  over: Partial<DesktopDeclaration> = {},
): DesktopDeclaration => ({
  name,
  transport: "stdio",
  command: "C:\\bin\\youtube-mcp.exe",
  args: [],
  env: {},
  url: undefined,
  headers: {},
  ...over,
});

/** Import depuis Claude Desktop assemblé avec des faux en mémoire. */
export function desktopImportHarness(
  declarations: DesktopDeclaration[],
  existing: RawMcpServer[] = [],
  programs: Record<string, string> = {},
) {
  const reader = new FakeClaudeConfigReader();
  reader.desktop = { state: "ok", value: { declarations, truncated: false } };
  const catalog = new FakeClaudeConnectorCatalog();
  catalog.servers = existing;
  const logger = new FakeLogger();
  const list = new ListConnectors({ catalog, publisher: new RecordingEventPublisher(), logger });
  const hasher = new FakeHasher();
  const discover = new DiscoverDesktopConnectors({
    reader,
    list,
    hasher,
    ids: new FakeDiscoveryEntryIds(),
    logger,
  });
  const consent = new FakeLocalConsent();
  const cli = new FakeClaudeMcpCli();
  const resolver = new FakeProgramResolver(programs).addFile("C:\\bin\\youtube-mcp.exe", COM_SPEC);
  const importer = new ImportDesktopConnector({
    discover,
    list,
    cli,
    consent,
    resolver,
    logger,
    comSpec: COM_SPEC,
  });
  return { reader, catalog, logger, list, discover, consent, cli, resolver, importer };
}
