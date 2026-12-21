import { readFileSync } from "node:fs";
import type { ConnectorTrustRegistry } from "../../application/ports/connector-trust-registry";
import {
  isTrustableScope,
  type TrustableConnectorScope,
  type TrustedConnector,
} from "../../domain/connectors/connector-trust";
import { writePrivateFile } from "./private-files";

/**
 * Connecteurs autorisés automatiquement (#296) : `~/.open-space/connector-trust.json` (0600). Ne
 * contient que la portée, le nom et l'empreinte (jamais une commande, une adresse ni un secret).
 * Chargé au démarrage ; un fichier illisible ou des entrées invalides n'autorisent RIEN. L'écriture
 * disque précède la mémoire pour une autorisation ; un retrait, lui, s'applique d'abord en mémoire
 * (jamais une autorisation conservée parce que le disque a échoué), puis lève si le disque échoue.
 */
export class FileConnectorTrustRegistry implements ConnectorTrustRegistry {
  private entries: TrustedConnector[] = [];

  constructor(private readonly file: string) {
    this.load();
  }

  isTrusted({ source, name, fingerprint }: TrustedConnector): boolean {
    return this.entries.some(
      (e) => e.source === source && e.name === name && e.fingerprint === fingerprint,
    );
  }

  trust(connector: TrustedConnector): void {
    const next = [
      ...this.without(connector.source, connector.name),
      { source: connector.source, name: connector.name, fingerprint: connector.fingerprint },
    ];
    this.save(next);
    this.entries = next;
  }

  forget(source: TrustableConnectorScope, name: string): void {
    const next = this.without(source, name);
    if (next.length === this.entries.length) return;
    this.entries = next;
    this.save(next);
  }

  list(): readonly TrustedConnector[] {
    return this.entries.map((e) => ({ ...e }));
  }

  private without(source: TrustableConnectorScope, name: string): TrustedConnector[] {
    return this.entries.filter((e) => !(e.source === source && e.name === name));
  }

  private load(): void {
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(this.file, "utf8"));
    } catch {
      return;
    }
    if (typeof data !== "object" || data === null) return;
    const servers: unknown = (data as { servers?: unknown }).servers;
    if (!Array.isArray(servers)) return;
    for (const item of servers as unknown[]) {
      if (typeof item !== "object" || item === null) continue;
      const { source, name, fingerprint } = item as Record<string, unknown>;
      if (
        isTrustableScope(typeof source === "string" ? source : undefined) &&
        typeof name === "string" &&
        name !== "" &&
        typeof fingerprint === "string" &&
        fingerprint !== ""
      ) {
        this.entries = [
          ...this.entries.filter((e) => !(e.source === source && e.name === name)),
          { source: source as TrustableConnectorScope, name, fingerprint },
        ];
      }
    }
  }

  private save(entries: readonly TrustedConnector[]): void {
    writePrivateFile(this.file, `${JSON.stringify({ version: 1, servers: entries }, null, 2)}\n`);
  }
}
