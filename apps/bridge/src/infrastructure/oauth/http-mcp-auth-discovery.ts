import type { AuthDiscovery, McpAuthDiscovery } from "../../application/ports/mcp-auth-discovery";
import {
  authorizationServerMetadataUrls,
  parseAuthorizationServerMetadata,
} from "../../domain/tools/oauth/authorization-server-metadata";
import { isAcceptableEndpoint } from "../../domain/tools/oauth/endpoint-rules";
import {
  chooseAuthorizationServer,
  parseProtectedResourceMetadata,
  wellKnownResourceMetadataUrl,
} from "../../domain/tools/oauth/protected-resource-metadata";
import { resourceMetadataUrlOf } from "../../domain/tools/oauth/www-authenticate";
import { HttpClientError } from "./bounded-http-client";
import type { HttpClient } from "./http-client";

/** Au-delà, les portées annoncées ne sont pas demandées (jamais un jeu de portées démesuré). */
const MAX_SCOPE_LENGTH = 500;

const INITIALIZE = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "open-space", version: "0" },
  },
});

/**
 * Découverte OAuth d'un connecteur distant (spécification d'autorisation MCP). Le connecteur est
 * interrogé SANS en-tête d'identité ni cookie ; un 401 avec `WWW-Authenticate` mène aux métadonnées
 * de ressource protégée (RFC 9728), puis à celles du serveur d'autorisation (RFC 8414, puis OpenID
 * Connect). Toutes les lectures de métadonnées suivent au plus quelques redirections, sans quitter
 * l'hôte ni quitter https. Aucun corps de réponse n'est relayé.
 */
export class HttpMcpAuthDiscovery implements McpAuthDiscovery {
  constructor(private readonly http: HttpClient) {}

  async discover(
    connector: { url: string; transport: "http" | "sse" },
    signal: AbortSignal,
  ): Promise<AuthDiscovery> {
    const probe = await this.http.send(
      connector.transport === "sse"
        ? {
            url: connector.url,
            method: "GET",
            headers: { Accept: "text/event-stream" },
            followRedirects: false,
            discardBody: true,
          }
        : {
            url: connector.url,
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json, text/event-stream",
            },
            body: INITIALIZE,
            followRedirects: false,
            // Seul le statut compte : jamais de flux (SSE) lu jusqu'au bout.
            discardBody: true,
          },
      signal,
    );
    if (probe.status !== 401) return { kind: "none" };

    const resource = await this.readResourceMetadata(
      connector.url,
      probe.header("www-authenticate"),
      signal,
    );
    if (resource === undefined) return { kind: "none" };
    const parsed = parseProtectedResourceMetadata(resource, connector.url);
    if (!parsed.ok) return { kind: "unsupported" };

    const issuer = chooseAuthorizationServer(parsed.value.authorizationServers, connector.url);
    if (issuer === undefined) return { kind: "unsupported" };
    const authorizationServer = await this.readAuthorizationServer(issuer, connector.url, signal);
    if (authorizationServer === undefined) return { kind: "unsupported" };

    const scope = parsed.value.scopes?.join(" ") ?? "";
    return {
      kind: "oauth",
      resource: connector.url,
      authorizationServer,
      ...(scope !== "" && scope.length <= MAX_SCOPE_LENGTH ? { scope } : {}),
    };
  }

  /** Premier document de métadonnées lisible : adresse du défi (si sûre), puis emplacement bien connu. */
  private async readResourceMetadata(
    connectorUrl: string,
    header: string | undefined,
    signal: AbortSignal,
  ): Promise<unknown> {
    const announced = header === undefined ? undefined : resourceMetadataUrlOf(header);
    const candidates = new Set<string>();
    if (announced !== undefined && isAcceptableEndpoint(announced, connectorUrl)) {
      candidates.add(announced);
    }
    candidates.add(wellKnownResourceMetadataUrl(connectorUrl));
    for (const url of candidates) {
      const document = await this.readJson(url, signal);
      if (document !== undefined) return document;
    }
    return undefined;
  }

  private async readAuthorizationServer(issuer: string, connectorUrl: string, signal: AbortSignal) {
    for (const url of authorizationServerMetadataUrls(issuer)) {
      const document = await this.readJson(url, signal);
      if (document === undefined) continue;
      const parsed = parseAuthorizationServerMetadata(document, { issuer, connectorUrl });
      if (parsed.ok) return parsed.value;
    }
    return undefined;
  }

  /** Document JSON lu en GET ; `undefined` s'il est absent, illisible ou injoignable. */
  private async readJson(url: string, signal: AbortSignal): Promise<unknown> {
    try {
      const response = await this.http.send(
        { url, method: "GET", headers: { Accept: "application/json" }, followRedirects: true },
        signal,
      );
      if (response.status !== 200) return undefined;
      return JSON.parse(response.text) as unknown;
    } catch (err) {
      if (signal.aborted && err instanceof HttpClientError) throw err;
      return undefined;
    }
  }
}
