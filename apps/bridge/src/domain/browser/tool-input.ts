import {
  BROWSER_AGENT_TOOLS,
  BROWSER_AGENT_TOOL_PREFIX,
  type BrowserAgentTool,
} from "@open-space/shared/domain";

/** Appel d'un outil du navigateur, validé (l'entrée brute vient de l'agent : non fiable). */
export type BrowserToolCall =
  | { tool: "navigate"; url: string }
  | { tool: "click"; ref: string; element?: string }
  | { tool: "type"; ref: string; element?: string; text: string; submit: boolean }
  | { tool: "snapshot" }
  | { tool: "screenshot" };

export type BrowserToolInputResult =
  { ok: true; call: BrowserToolCall } | { ok: false; message: string };

const MAX_URL_LENGTH = 4_096;
const MAX_TEXT_LENGTH = 10_000;
const MAX_ELEMENT_LENGTH = 200;
/** Références du `snapshot` : `e2`, `f1e3`. */
const REF_PATTERN = /^[A-Za-z0-9]{1,32}$/;

const invalid = (message: string): BrowserToolInputResult => ({ ok: false, message });

function field(input: unknown, key: string): unknown {
  return typeof input === "object" && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>)[key]
    : undefined;
}

/** Description libre de l'élément (aide de l'agent) : bornée, ignorée si ce n'est pas du texte. */
function elementOf(input: unknown): { element?: string } {
  const element = field(input, "element");
  return typeof element === "string" && element !== ""
    ? { element: element.slice(0, MAX_ELEMENT_LENGTH) }
    : {};
}

/** Valide l'entrée d'un outil ; les messages de refus ne reprennent jamais la valeur reçue. */
export function parseBrowserToolInput(
  tool: BrowserAgentTool,
  input: unknown,
): BrowserToolInputResult {
  switch (tool) {
    case "navigate": {
      const url = field(input, "url");
      if (typeof url !== "string" || url === "" || url.length > MAX_URL_LENGTH) {
        return invalid("navigate : « url » requise (texte non vide)");
      }
      return { ok: true, call: { tool, url } };
    }
    case "click": {
      const ref = field(input, "ref");
      if (typeof ref !== "string" || !REF_PATTERN.test(ref)) {
        return invalid("click : « ref » requise (référence du dernier snapshot, ex. e12)");
      }
      return { ok: true, call: { tool, ref, ...elementOf(input) } };
    }
    case "type": {
      const ref = field(input, "ref");
      const text = field(input, "text");
      const submit = field(input, "submit");
      if (typeof ref !== "string" || !REF_PATTERN.test(ref)) {
        return invalid("type : « ref » requise (référence du dernier snapshot, ex. e12)");
      }
      if (typeof text !== "string" || text.length > MAX_TEXT_LENGTH) {
        return invalid("type : « text » requis (texte d'au plus 10 000 caractères)");
      }
      if (submit !== undefined && typeof submit !== "boolean") {
        return invalid("type : « submit » doit être un booléen");
      }
      return { ok: true, call: { tool, ref, text, submit: submit === true, ...elementOf(input) } };
    }
    case "snapshot":
    case "screenshot":
      return { ok: true, call: { tool } };
  }
}

/** Nom complet d'un outil, tel que le voient l'agent, la garde et `permission.request`. */
export const browserToolName = (tool: BrowserAgentTool): string =>
  `${BROWSER_AGENT_TOOL_PREFIX}${tool}`;

/** Outil du navigateur désigné par un nom complet, `undefined` pour tout autre nom. */
export function parseBrowserToolName(name: string): BrowserAgentTool | undefined {
  if (!name.startsWith(BROWSER_AGENT_TOOL_PREFIX)) return undefined;
  const short = name.slice(BROWSER_AGENT_TOOL_PREFIX.length);
  return (BROWSER_AGENT_TOOLS as readonly string[]).includes(short)
    ? (short as BrowserAgentTool)
    : undefined;
}
