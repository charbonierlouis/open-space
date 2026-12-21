import type { ConnectorTrustRegistry } from "../application/ports/connector-trust-registry";
import type {
  TrustableConnectorScope,
  TrustedConnector,
} from "../domain/connectors/connector-trust";

/** Registre en mémoire pour les tests. */
export class FakeConnectorTrustRegistry implements ConnectorTrustRegistry {
  private entries: TrustedConnector[] = [];

  isTrusted({ source, name, fingerprint }: TrustedConnector): boolean {
    return this.entries.some(
      (e) => e.source === source && e.name === name && e.fingerprint === fingerprint,
    );
  }

  trust(connector: TrustedConnector): void {
    this.forget(connector.source, connector.name);
    this.entries.push({ ...connector });
  }

  forget(source: TrustableConnectorScope, name: string): void {
    this.entries = this.entries.filter((e) => !(e.source === source && e.name === name));
  }

  list(): readonly TrustedConnector[] {
    return [...this.entries];
  }
}
