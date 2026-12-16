import type {
  ConnectorSearchApi,
  ConnectorSearchOutcome,
} from "../application/connector-search-api";
import type { ConnectorSuggestion, RegistryPackage } from "../domain/connector-registry";
import type { FetchLike } from "./http-company-api";
import { isObject, isString, sendJson, type Json } from "./http-json";

const NO_STORE = { cache: "no-store" } as const;
const UNAVAILABLE: ConnectorSearchOutcome = { status: "unavailable" };

/**
 * Adapter du port `ConnectorSearchApi` par `fetch` (même origine, `GET /api/connector-registry`).
 * Toute panne (réseau, 401, 429, 5xx, réponse illisible) est « indisponible » : l'écran invite alors
 * à coller l'adresse. Chaque suggestion est recopiée champ par champ, celles mal formées sont jetées.
 */
export class HttpConnectorSearchApi implements ConnectorSearchApi {
  constructor(private readonly fetchFn: FetchLike) {}

  async search(query: string): Promise<ConnectorSearchOutcome> {
    const response = await sendJson(
      this.fetchFn,
      `/api/connector-registry?q=${encodeURIComponent(query)}`,
      NO_STORE,
    );
    if (!response.ok) return UNAVAILABLE;
    const { body } = response.value;
    if (!isObject(body)) return UNAVAILABLE;
    if (body.status === "unavailable") return UNAVAILABLE;
    if (body.status !== "ok" || !Array.isArray(body.suggestions)) return UNAVAILABLE;
    return { status: "ok", suggestions: body.suggestions.flatMap(toSuggestion) };
  }
}

const transportOf = (value: unknown): "http" | "sse" | null =>
  value === "http" || value === "sse" ? value : null;

function toPackages(value: unknown): RegistryPackage[] | null {
  if (!Array.isArray(value)) return null;
  const packages: RegistryPackage[] = [];
  for (const item of value) {
    if (!isObject(item) || !isString(item.registryType) || !isString(item.identifier)) return null;
    packages.push({ registryType: item.registryType, identifier: item.identifier });
  }
  return packages;
}

function toSuggestion(value: unknown): ConnectorSuggestion[] {
  if (!isObject(value) || !isString(value.name) || !isString(value.description)) return [];
  const { name, description } = value;
  const common = (v: Json) => ({ url: v.url, transport: transportOf(v.transport) });
  switch (value.kind) {
    case "connectable": {
      const { url, transport } = common(value);
      return isString(url) && transport
        ? [{ kind: "connectable", name, description, url, transport }]
        : [];
    }
    case "key_required": {
      const { url, transport } = common(value);
      const { headerName } = value;
      return isString(url) && transport && isString(headerName)
        ? [{ kind: "key_required", name, description, url, transport, headerName }]
        : [];
    }
    case "local_install": {
      const packages = toPackages(value.packages);
      return packages ? [{ kind: "local_install", name, description, packages }] : [];
    }
    default:
      return [];
  }
}
