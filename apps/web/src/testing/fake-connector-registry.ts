import type {
  ConnectorRegistry,
  RegistryAnswer,
} from "@/features/organisation/application/connector-registry";

/** Faux en mémoire du registre (tests) : répond ce qu'on lui a donné et retient les requêtes reçues. */
export class FakeConnectorRegistry implements ConnectorRegistry {
  readonly queries: string[] = [];

  constructor(private answer: RegistryAnswer | Error = { status: "ok", entries: [] }) {}

  respond(answer: RegistryAnswer | Error): void {
    this.answer = answer;
  }

  async search(query: string): Promise<RegistryAnswer> {
    this.queries.push(query);
    if (this.answer instanceof Error) throw this.answer;
    return this.answer;
  }
}
