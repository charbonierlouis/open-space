import { MAX_TOOL_ID_LENGTH, TOOL_ID_PATTERN } from "@open-space/shared/domain";

/**
 * Nom proposé dans Claude Code pour un serveur de Claude Desktop : tel quel s'il respecte
 * `TOOL_ID_PATTERN` ; sinon minuscules, espaces et `_` en `-`, autres caractères retirés, tirets
 * répétés ou en bordure retirés, coupé à `MAX_TOOL_ID_LENGTH`. Vide si rien n'en reste (refusé).
 */
export function desktopConnectorNameOf(name: string): string {
  if (TOOL_ID_PATTERN.test(name) && name.length <= MAX_TOOL_ID_LENGTH) return name;
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\s_]/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, MAX_TOOL_ID_LENGTH)
    .replace(/-$/, "");
}
