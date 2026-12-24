import { isSensitiveSegment } from "../workspace/sensitive-paths";

/** Liste fermée des outils d'une discussion : lecture seule, quels que soient les droits de l'agent. */
export const AGENT_CHAT_TOOLS = ["Read", "Glob", "Grep"] as const;
export type AgentChatTool = (typeof AGENT_CHAT_TOOLS)[number];

export const isAgentChatTool = (tool: string): tool is AgentChatTool =>
  (AGENT_CHAT_TOOLS as readonly string[]).includes(tool);

/**
 * Segment interdit en discussion : sensible, ou d'une forme que Windows réinterprète et qui
 * contournerait les motifs (`:` d'un flux alternatif, point ou espace final). `.` et `..` sont de
 * la navigation, jugée par le confinement.
 */
export function isForbiddenChatSegment(segment: string): boolean {
  if (segment === "." || segment === "..") return false;
  return segment.includes(":") || /[. ]$/.test(segment) || isSensitiveSegment(segment);
}

/**
 * Entrée de `Grep` imposée : noms de fichiers seulement, sans coupure. La liste seule trahirait un
 * secret deviné : elle est ensuite filtrée. `head_limit: 0` évite qu'un fichier écarté y prenne
 * la place d'un autre.
 */
export function restrictGrepInput(input: Record<string, unknown>): Record<string, unknown> {
  const kept = Object.fromEntries(
    ["pattern", "path", "glob", "type", "-i"]
      .filter((key) => input[key] !== undefined)
      .map((key) => [key, input[key]]),
  );
  return { ...kept, output_mode: "files_with_matches", head_limit: 0 };
}
