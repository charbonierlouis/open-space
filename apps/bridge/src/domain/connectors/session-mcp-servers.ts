import { mcpServerOfTool } from "@open-space/shared/domain";
import { isReservedMcpServerName, normalizeMcpServerName } from "./mcp-server-name";
import { classifyMcpServerSource } from "./mcp-server-source";

/** Refus d'un outil MCP dont le serveur n'a pas une source admise (garde D2). */
export const MCP_SERVER_REFUSED_MESSAGE =
  "Cet outil appartient à un serveur MCP que cette session n'est pas autorisée à utiliser (source non reconnue).";

/** Serveur MCP chargé par la session, tel que le rapporte le moteur après le démarrage. */
export interface LoadedMcpServer {
  /** Nom brut du serveur dans la configuration (`claude.ai Figma`). */
  name: string;
  /** Provenance rapportée par le moteur ; absente sur un moteur plus ancien (donc refusée). */
  source?: string | undefined;
  /** Outils que le serveur annote « lecture seule » (annotation déclarée par le serveur lui-même). */
  readOnlyTools: readonly string[];
}

type Verdict = "connector" | "refused" | "other";

interface Entry {
  /** Nom tel qu'écrit dans `mcp__<serveur>__<outil>`. */
  normalized: string;
  verdict: Verdict;
  readOnly: readonly string[];
}

/**
 * Serveurs MCP réellement chargés par UNE session (D2) : la confiance se décide sur `source`, jamais
 * sur le nom. Un connecteur (`user`, `claudeai`, `managed`) est admis ; `sdk` et `plugin` suivent la
 * règle ordinaire des outils ; toute autre source, ou un nom réservé aux serveurs internes pris par
 * un serveur qui n'est pas `sdk`, est refusée. Les noms exposés sont ceux de `mcp__<serveur>__<outil>`
 * (normalisés par Claude Code) ; si deux serveurs partagent le même nom normalisé et que l'un est
 * refusé, le nom l'est. « Toujours autoriser » n'ouvre qu'un connecteur admis, pour cette session
 * seulement.
 */
export class SessionMcpServers {
  private readonly servers = new Map<string, Entry>();
  private readonly opened = new Set<string>();

  /** Prend en compte les serveurs rapportés ; un serveur déjà vu (même nom brut) est remplacé. */
  report(loaded: readonly LoadedMcpServer[]): void {
    for (const server of loaded) {
      const kind = classifyMcpServerSource(server.source);
      const verdict: Verdict =
        kind === "refused" || (kind !== "sdk" && isReservedMcpServerName(server.name))
          ? "refused"
          : kind === "sdk" || kind === "plugin"
            ? "other"
            : "connector";
      this.servers.set(server.name, {
        normalized: normalizeMcpServerName(server.name),
        verdict,
        readOnly: server.readOnlyTools,
      });
    }
    // Un serveur ouvert qui n'est plus un connecteur admis n'est plus ouvert.
    const admitted = new Set(this.connectorNames());
    for (const name of this.opened) if (!admitted.has(name)) this.opened.delete(name);
  }

  /** Noms normalisés des connecteurs admis, dans l'ordre de rapport. */
  connectorNames(): string[] {
    return this.namesWith("connector");
  }

  /** Noms normalisés des serveurs refusés, dans l'ordre de rapport. */
  refusedNames(): string[] {
    return this.namesWith("refused");
  }

  /** Noms normalisés des connecteurs ouverts par « Toujours autoriser ». */
  openNames(): string[] {
    return [...this.opened];
  }

  /** Ouvre un connecteur admis pour la session ; `false` pour tout autre serveur. */
  open(server: string): boolean {
    if (!this.connectorNames().includes(server)) return false;
    this.opened.add(server);
    return true;
  }

  /** L'outil est-il annoté « lecture seule » par un connecteur admis de la session ? */
  isReadOnlyTool(toolName: string): boolean {
    const server = mcpServerOfTool(toolName);
    if (server === undefined || !this.connectorNames().includes(server)) return false;
    const tool = toolName.slice(`mcp__${server}__`.length);
    return [...this.servers.values()].some(
      (entry) =>
        entry.normalized === server &&
        entry.verdict === "connector" &&
        entry.readOnly.includes(tool),
    );
  }

  /** Verdict combiné par nom normalisé : un refus l'emporte, puis un connecteur, puis le reste. */
  private namesWith(wanted: Verdict): string[] {
    const combined = new Map<string, Verdict>();
    for (const { normalized, verdict } of this.servers.values()) {
      const previous = combined.get(normalized);
      combined.set(
        normalized,
        previous === "refused" || verdict === "refused" ? "refused" : verdict,
      );
    }
    return [...combined].filter(([, verdict]) => verdict === wanted).map(([name]) => name);
  }
}
