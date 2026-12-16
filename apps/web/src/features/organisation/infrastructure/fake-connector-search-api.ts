import type {
  ConnectorSearchApi,
  ConnectorSearchOutcome,
} from "../application/connector-search-api";

/** Faux en mémoire du port (tests et développement) : répond ce qu'on lui donne, retient les recherches. */
export class FakeConnectorSearchApi implements ConnectorSearchApi {
  readonly queries: string[] = [];

  constructor(private outcome: ConnectorSearchOutcome = { status: "ok", suggestions: [] }) {}

  respond(outcome: ConnectorSearchOutcome): void {
    this.outcome = outcome;
  }

  async search(query: string): Promise<ConnectorSearchOutcome> {
    this.queries.push(query);
    return this.outcome;
  }
}
