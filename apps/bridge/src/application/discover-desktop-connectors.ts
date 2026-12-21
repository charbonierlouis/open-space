import type { DiscoverySourceState } from "@open-space/shared/domain";
import type { DesktopAssessment } from "../domain/connectors/desktop/assess-desktop-connector";
import { assessDesktopDeclarations } from "../domain/connectors/desktop/assess-desktop-declarations";
import { desktopConnectorFingerprint } from "../domain/connectors/desktop/desktop-connector-fingerprint";
import {
  summarizeDesktopConnector,
  type DesktopConnectorSummary,
} from "../domain/connectors/desktop/desktop-connector-summary";
import type {
  DesktopConfig,
  DesktopDeclaration,
} from "../domain/connectors/desktop/parse-desktop-config";
import { MAX_CONFIG_FILE_BYTES } from "./discover-installed-tools";
import type { ListConnectors } from "./list-connectors";
import type { ClaudeConfigReader } from "./ports/claude-config-reader";
import type { DiscoveryEntryIds } from "./ports/discovery-entry-ids";
import type { Hasher } from "./ports/hasher";
import type { Logger } from "./ports/logger";

/** Serveur de Claude Desktop proposé à l'import : résumé SANS secret et identifiant opaque. */
export interface DesktopDiscoveryEntry extends DesktopConnectorSummary {
  entryId: string;
}

export type DesktopDiscovery =
  | { state: "ok"; entries: DesktopDiscoveryEntry[]; truncated: boolean }
  | { state: Exclude<DiscoverySourceState, "ok"> | "unsupported" };

export type DesktopEntryRefusal = "unknown_entry" | "changed" | "not_importable" | "already_exists";

/** Entrée relue et revérifiée : la déclaration COMPLÈTE (secrets compris) ne sort jamais du bridge. */
export type ResolvedDesktopEntry =
  | {
      ok: true;
      declaration: DesktopDeclaration;
      assessment: Extract<DesktopAssessment, { importable: true }>;
    }
  | { ok: false; reason: DesktopEntryRefusal };

export interface DiscoverDesktopConnectorsDeps {
  reader: Pick<ClaudeConfigReader, "readDesktopConfig">;
  list: Pick<ListConnectors, "execute">;
  hasher: Hasher;
  ids: DiscoveryEntryIds;
  logger: Logger;
}

type Reading =
  | { ok: true; config: DesktopConfig }
  | { ok: false; state: Exclude<DesktopDiscovery["state"], "ok"> };

/**
 * Découverte des serveurs MCP de Claude Desktop (import vers Claude Code, #357) : lit le fichier en
 * lecture seule, croise ses noms avec la liste de Claude Code, et rend des résumés sans secret avec
 * des identifiants opaques. Retient (nom, empreinte) de chaque entrée : l'import relit le fichier et
 * refuse une entrée modifiée depuis. Ne rejette jamais : une lecture impossible donne son état.
 */
export class DiscoverDesktopConnectors {
  private known = new Map<string, { name: string; fingerprint: string }>();

  constructor(private readonly deps: DiscoverDesktopConnectorsDeps) {}

  async execute(): Promise<DesktopDiscovery> {
    const reading = await this.read();
    if (!reading.ok) {
      this.known = new Map();
      return { state: reading.state };
    }
    const { declarations, truncated } = reading.config;
    const assessments = assessDesktopDeclarations(declarations, await this.existingNames());
    const known = new Map<string, { name: string; fingerprint: string }>();
    const entries = declarations.map((declaration, index): DesktopDiscoveryEntry => {
      const entryId = this.deps.ids.newEntryId();
      known.set(entryId, {
        name: declaration.name,
        fingerprint: desktopConnectorFingerprint(declaration, this.deps.hasher),
      });
      return {
        entryId,
        ...summarizeDesktopConnector(declaration, assessments[index]!),
      };
    });
    this.known = known;
    return { state: "ok", entries, truncated };
  }

  /** (Nom, empreinte) retenus pour un identifiant de la DERNIÈRE découverte. */
  entryOf(entryId: string): { name: string; fingerprint: string } | undefined {
    return this.known.get(entryId);
  }

  /**
   * Relit le fichier et revérifie l'entrée : identifiant connu, déclaration toujours présente et
   * inchangée (empreinte), importable (nom libre dans Claude Code, pas un doublon).
   */
  async resolve(entryId: string): Promise<ResolvedDesktopEntry> {
    const entry = this.known.get(entryId);
    if (entry === undefined) return { ok: false, reason: "unknown_entry" };
    const reading = await this.read();
    if (!reading.ok) return { ok: false, reason: "changed" };
    const { declarations } = reading.config;
    const index = declarations.findIndex((declaration) => declaration.name === entry.name);
    const declaration = declarations[index];
    if (
      declaration === undefined ||
      desktopConnectorFingerprint(declaration, this.deps.hasher) !== entry.fingerprint
    ) {
      return { ok: false, reason: "changed" };
    }
    const assessment = assessDesktopDeclarations(declarations, await this.existingNames())[index]!;
    if (assessment.importable) return { ok: true, declaration, assessment };
    if (assessment.reason === "already_in_claude_code") {
      return { ok: false, reason: "already_exists" };
    }
    // Un doublon de nom (`duplicate_name`) est un refus de la découverte : à l'import, non importable.
    return { ok: false, reason: "not_importable" };
  }

  /** Noms connus de Claude Code (toutes portées) ; liste indisponible : aucun nom connu. */
  private async existingNames(): Promise<string[]> {
    const listing = await this.deps.list.execute();
    return listing.state === "ok" ? listing.connectors.map((connector) => connector.name) : [];
  }

  /** Lecture sans rejet : le moindre échec devient `unreadable`, le message n'est jamais journalisé. */
  private async read(): Promise<Reading> {
    try {
      const reading = await this.deps.reader.readDesktopConfig({ maxBytes: MAX_CONFIG_FILE_BYTES });
      return reading.state === "ok"
        ? { ok: true, config: reading.value }
        : { ok: false, state: reading.state };
    } catch {
      this.deps.logger.info("Import Claude Desktop : configuration illisible.");
      return { ok: false, state: "unreadable" };
    }
  }
}
