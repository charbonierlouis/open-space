import type { SessionToolRef } from "@open-space/shared/contracts";
import { BROWSER_TOOL_ID, type ToolRef } from "../domain/tool";

/**
 * Couche anti-corruption (#117) : outil de l'entreprise (domaine) → référence du protocole
 * (`SessionToolRef`, union fermée, sans secret). Construite champ par champ : un champ inconnu
 * (jeton, `env`, `headers`) n'est jamais recopié. `null` si l'outil est incomplet (le domaine ne
 * le produit pas, mais une donnée relue d'un stockage ne doit pas partir au bridge à moitié).
 */
export function toSessionToolRef(tool: ToolRef): SessionToolRef | null {
  const { id, name } = tool;
  switch (tool.kind) {
    case "browser":
      return { kind: "browser", id: BROWSER_TOOL_ID, name };
    case "plugin":
      return tool.path === undefined ? null : { kind: "plugin", id, name, path: tool.path };
    case "connector":
      if (tool.transport === "stdio") {
        return tool.command === undefined
          ? null
          : { kind: "connector", id, name, transport: "stdio", command: tool.command };
      }
      if (tool.transport === "http" || tool.transport === "sse") {
        return tool.url === undefined
          ? null
          : { kind: "connector", id, name, transport: tool.transport, url: tool.url };
      }
      return null;
    default:
      return null;
  }
}

/** Références valides d'une liste d'outils (les incomplets sont écartés). */
export function toSessionToolRefs(tools: readonly ToolRef[]): SessionToolRef[] {
  return tools.flatMap((tool) => {
    const ref = toSessionToolRef(tool);
    return ref ? [ref] : [];
  });
}
