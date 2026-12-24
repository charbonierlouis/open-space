import { isSensitiveSegment } from "../workspace/sensitive-paths";

/** Liste fermée des outils d'une discussion : lecture seule, quels que soient les droits de l'agent. */
export const AGENT_CHAT_TOOLS = ["Read", "Glob", "Grep"] as const;
export type AgentChatTool = (typeof AGENT_CHAT_TOOLS)[number];

export const isAgentChatTool = (tool: string): tool is AgentChatTool =>
  (AGENT_CHAT_TOOLS as readonly string[]).includes(tool);

/**
 * Secrets refusés en discussion en plus des règles communes : la garde est ici la seule barrière,
 * et la réponse est enregistrée.
 */
const CHAT_SECRET_PATTERNS: readonly RegExp[] = [
  /\.env(\..+)?$/i,
  /^\.?([\w.-]*[._-])?(credentials|secrets?)([._-][\w.-]*)?\.(json|ya?ml|toml|ini|env|txt|xml|properties)$/i,
  /^settings\.local\.json$/i,
];

/** Forme d'un nom abrégé « 8.3 » de Windows (`ENV~1`, `CREDEN~1.JSO`). */
const WINDOWS_SHORT_NAME = /^[^.]{1,6}~\d+(\.[^.]{0,3})?$/;

/**
 * Segment interdit en discussion : sensible, ou d'une forme que Windows réinterprète et qui
 * contournerait les motifs (`:` d'un flux alternatif, point ou espace final, nom abrégé). `.` et
 * `..` sont de la navigation, jugée par le confinement.
 */
export function isForbiddenChatSegment(segment: string): boolean {
  if (segment === "." || segment === "..") return false;
  if (segment.includes(":") || /[. ]$/.test(segment)) return true;
  if (WINDOWS_SHORT_NAME.test(segment)) return true;
  return isSensitiveSegment(segment) || CHAT_SECRET_PATTERNS.some((p) => p.test(segment));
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
