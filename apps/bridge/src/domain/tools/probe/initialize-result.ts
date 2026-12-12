import { firstSseEvents } from "./sse-events";
import type { ServerInfo } from "./probe-outcome";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** `serverInfo` d'une réponse JSON-RPC `initialize` valide (id 1, `protocolVersion`, `serverInfo.name`). */
function serverInfoOf(message: unknown): ServerInfo | undefined {
  if (!isRecord(message) || message.jsonrpc !== "2.0" || message.id !== 1) return undefined;
  const { result } = message;
  if (!isRecord(result) || typeof result.protocolVersion !== "string") return undefined;
  const { serverInfo } = result;
  if (!isRecord(serverInfo) || typeof serverInfo.name !== "string") return undefined;
  return typeof serverInfo.title === "string"
    ? { name: serverInfo.name, title: serverInfo.title }
    : { name: serverInfo.name };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Lit la réponse `initialize` d'un serveur MCP, en JSON ou en flux SSE (premier événement qui la
 * porte). Une erreur JSON-RPC, une autre réponse ou un texte illisible : `undefined`.
 */
export function readInitializeResult(
  contentType: string | undefined,
  body: string,
): ServerInfo | undefined {
  const type = (contentType ?? "").split(";")[0]!.trim().toLowerCase();
  if (type === "application/json") return serverInfoOf(parseJson(body));
  if (type === "text/event-stream") {
    for (const event of firstSseEvents(body, true)) {
      const info = serverInfoOf(parseJson(event.data));
      if (info) return info;
    }
  }
  return undefined;
}

/** Arrêt de lecture : le texte lu porte déjà une réponse `initialize` complète (JSON ou événement SSE). */
export function hasInitializeResult(text: string): boolean {
  if (serverInfoOf(parseJson(text)) !== undefined) return true;
  return firstSseEvents(text).some((event) => serverInfoOf(parseJson(event.data)) !== undefined);
}
