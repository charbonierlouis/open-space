import { DECLARE_DELIVERABLE_TOOL, DELIVERABLE_MCP_SERVER_NAME } from "@open-space/shared/domain";

/** Nom complet (préfixé par le moteur) de l'outil de déclaration d'un livrable, vu par la garde et `allowedTools`. */
export const DECLARE_DELIVERABLE_TOOL_NAME = `mcp__${DELIVERABLE_MCP_SERVER_NAME}__${DECLARE_DELIVERABLE_TOOL}`;
