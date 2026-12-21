import { isTrustableScope, type TrustedConnector } from "./connector-trust";
import { isReservedMcpServerName, normalizeMcpServerName } from "./mcp-server-name";
import {
  classifyMcpServerSource,
  type McpServerRef,
  type McpServerSourceClass,
} from "./mcp-server-source";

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
  /** Empreinte de la configuration (transport + adresse ou commande, sans secret) ; absente : jamais autorisé (#296). */
  fingerprint?: string | undefined;
}

type Verdict = "connector" | "refused" | "other";

interface Entry {
  /** Nom brut de la configuration (clé de l'autorisation automatique, #296). */
  rawName: string;
  fingerprint: string | undefined;
  /** Nom tel qu'écrit dans `mcp__<serveur>__<outil>`. */
  normalized: string;
  /** Famille de la source rapportée : un serveur est désigné par (source, nom normalisé). */
  source: McpServerSourceClass;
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
        rawName: server.name,
        fingerprint: server.fingerprint,
        normalized: normalizeMcpServerName(server.name),
        source: kind,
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

  /** Noms normalisés de tous les serveurs vus par la session, quel que soit leur verdict. */
  knownNames(): string[] {
    return [...new Set([...this.servers.values()].map((entry) => entry.normalized))];
  }

  /**
   * Noms normalisés des connecteurs autorisés automatiquement (#296) : connecteur admis de portée
   * `user` ou `claudeai` (jamais `managed`), dont (source, nom brut, empreinte) est autorisé. Un nom
   * partagé par plusieurs serveurs n'est autorisé que si TOUS le sont. À rappeler à chaque appel
   * d'outil : retirer l'autorisation prend effet à l'appel suivant.
   */
  trustedNames(isTrusted: (connector: TrustedConnector) => boolean): string[] {
    const trusted: string[] = [];
    for (const name of this.connectorNames()) {
      const sharing = [...this.servers.values()].filter((entry) => entry.normalized === name);
      const allTrusted = sharing.every(
        (entry) =>
          entry.verdict === "connector" &&
          isTrustableScope(entry.source) &&
          entry.fingerprint !== undefined &&
          isTrusted({ source: entry.source, name: entry.rawName, fingerprint: entry.fingerprint }),
      );
      if (allTrusted) trusted.push(name);
    }
    return trusted;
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

  /**
   * L'outil est-il annoté « lecture seule » par un connecteur admis de la session ? Le serveur est celui
   * que désigne `server` (provenance du crochet : source ET nom normalisé) ; sans provenance, tous les
   * serveurs dont le nom préfixe l'outil doivent être des connecteurs qui l'annotent (`a` et `a__b`
   * donnent le même `mcp__a__b__c`).
   */
  isReadOnlyTool(toolName: string, server?: McpServerRef): boolean {
    const candidates = this.candidatesOf(toolName, server);
    if (candidates.length === 0) return false;
    const refused = new Set(this.refusedNames());
    return candidates.every(
      (entry) =>
        entry.verdict === "connector" &&
        !refused.has(entry.normalized) &&
        entry.readOnly.includes(toolName.slice(`mcp__${entry.normalized}__`.length)),
    );
  }

  /** Serveurs rapportés que peut désigner cet outil (un seul si la provenance est connue). */
  private candidatesOf(toolName: string, server?: McpServerRef): Entry[] {
    if (server !== undefined) {
      const normalized = normalizeMcpServerName(server.name);
      const kind = classifyMcpServerSource(server.source);
      return [...this.servers.values()].filter(
        (entry) =>
          entry.normalized === normalized &&
          entry.source === kind &&
          toolName.startsWith(`mcp__${normalized}__`),
      );
    }
    return [...this.servers.values()].filter(
      (entry) =>
        toolName.startsWith(`mcp__${entry.normalized}__`) &&
        toolName.length > `mcp__${entry.normalized}__`.length,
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
