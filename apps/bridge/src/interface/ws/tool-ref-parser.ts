import {
  MAX_COMPANY_TOOLS,
  MAX_TOOL_ID_LENGTH,
  TOOL_ID_PATTERN,
  TOOL_KINDS,
  TOOL_TRANSPORTS,
  type ToolKind,
  type ToolTransport,
} from "@open-space/shared/domain";
import type { ToolRef } from "../../domain/tools/tool-ref";

// Forme des références d'outils reçues (`SessionToolRef`, NON fiables) : types des champs
// uniquement. Les règles de contenu (motifs, secrets, chemins) relèvent du domaine, qui répond
// `invalid` par outil. Champs superflus retirés : un secret glissé dans une référence n'est jamais
// conservé.

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isKind = (value: unknown): value is ToolKind =>
  typeof value === "string" && (TOOL_KINDS as readonly string[]).includes(value);
const isTransport = (value: unknown): value is ToolTransport =>
  typeof value === "string" && (TOOL_TRANSPORTS as readonly string[]).includes(value);

/** Référence de forme correcte (champs superflus retirés), ou `null`. */
export function parseToolRef(value: unknown): ToolRef | null {
  if (!isRecord(value)) return null;
  const { kind, id, name } = value;
  if (!isKind(kind) || typeof id !== "string" || typeof name !== "string") return null;
  // L'identifiant est repris dans le journal, les rapports et le prompt : seule la forme d'un slug
  // est acceptée (jamais de séquence de contrôle venue de la page).
  if (id.length > MAX_TOOL_ID_LENGTH || !TOOL_ID_PATTERN.test(id)) return null;
  switch (kind) {
    case "browser":
      return { kind, id, name };
    case "plugin":
      return typeof value.path === "string" ? { kind, id, name, path: value.path } : null;
    case "connector": {
      const { transport } = value;
      if (!isTransport(transport)) return null;
      if (transport === "stdio") {
        return typeof value.command === "string"
          ? { kind, id, name, transport, command: value.command }
          : null;
      }
      return typeof value.url === "string" ? { kind, id, name, transport, url: value.url } : null;
    }
  }
}

export type ToolRefsParse = { ok: true; tools: ToolRef[] } | { ok: false; message: string };

/** Liste de références : au plus `MAX_COMPANY_TOOLS`, toutes bien formées, identifiants uniques. */
export function parseToolRefs(value: unknown): ToolRefsParse {
  if (!Array.isArray(value)) return { ok: false, message: "tools doit être une liste" };
  if (value.length > MAX_COMPANY_TOOLS) {
    return { ok: false, message: `tools : au plus ${MAX_COMPANY_TOOLS} outils` };
  }
  const tools: ToolRef[] = [];
  for (const raw of value as unknown[]) {
    const tool = parseToolRef(raw);
    if (!tool) return { ok: false, message: "tools : référence d'outil mal formée" };
    tools.push(tool);
  }
  if (new Set(tools.map((tool) => tool.id)).size !== tools.length) {
    return { ok: false, message: "tools : identifiant d'outil en double" };
  }
  return { ok: true, tools };
}
