/**
 * Corps de la requête `initialize` (spécification MCP) envoyée à un serveur distant pour savoir s'il
 * répond, et comment (#191, #192). Fixe : ni la page ni un serveur ne le choisit. Aucun outil n'est
 * appelé, aucune notification `initialized` n'est envoyée.
 */
export const MCP_INITIALIZE_REQUEST = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "open-space", version: "0" },
  },
} as const;
