import { MAX_TOOL_LINK_MESSAGE_LENGTH, type ToolLinkStatus } from "@open-space/shared/domain";
import { neutralizeControlCharacters } from "../text/neutralize";

/** État de liaison d'un outil, en termes du domaine (le DTO `ToolLinkReport` en est le transport). */
export interface ToolLinkReport {
  toolId: string;
  status: ToolLinkStatus;
  message?: string;
}

/** Rapport d'état ; `message` neutralisé et coupé à `MAX_TOOL_LINK_MESSAGE_LENGTH` (jamais un secret). */
export function toolLinkReport(
  toolId: string,
  status: ToolLinkStatus,
  message?: string,
): ToolLinkReport {
  if (message === undefined) return { toolId, status };
  const text = neutralizeControlCharacters(message);
  return {
    toolId,
    status,
    message:
      text.length > MAX_TOOL_LINK_MESSAGE_LENGTH
        ? `${text.slice(0, MAX_TOOL_LINK_MESSAGE_LENGTH - 1)}…`
        : text,
  };
}

/**
 * État d'une référence valide d'après l'autorisation locale de son identifiant : `linked` pour
 * l'empreinte EXACTE, `changed` si une autre empreinte est autorisée (la référence a été modifiée :
 * l'ancienne autorisation et l'ancienne clé ne valent pas), sinon `unlinked`.
 */
export function linkStatusOf(
  approvedFingerprint: string | undefined,
  fingerprint: string,
): "linked" | "changed" | "unlinked" {
  if (approvedFingerprint === undefined) return "unlinked";
  return approvedFingerprint === fingerprint ? "linked" : "changed";
}

/** Statut de connexion d'un serveur MCP chargé, tel que le rapporte le moteur (SDK). */
export type McpConnectionStatus = "connected" | "failed" | "needs-auth" | "pending" | "disabled";

/**
 * Traduction d'un statut du moteur après démarrage : `failed` → `unreachable` ; `needs-auth` →
 * `expired` si un identifiant est enregistré (il est refusé), sinon `unlinked` ; `connected` →
 * `linked` ; `pending` et `disabled` : rien à signaler.
 */
export function runtimeStatusOf(
  status: McpConnectionStatus,
  hasCredential: boolean,
): ToolLinkStatus | undefined {
  switch (status) {
    case "failed":
      return "unreachable";
    case "needs-auth":
      return hasCredential ? "expired" : "unlinked";
    case "connected":
      return "linked";
    case "pending":
    case "disabled":
      return undefined;
  }
}

/** Sépare les outils reliés (chargés dans la session) des autres (listés avec leur raison). */
export function partitionByLink<T extends { report: ToolLinkReport }>(
  items: readonly T[],
): { loaded: T[]; unavailable: ToolLinkReport[] } {
  const loaded: T[] = [];
  const unavailable: ToolLinkReport[] = [];
  for (const item of items) {
    if (item.report.status === "linked") loaded.push(item);
    else unavailable.push(item.report);
  }
  return { loaded, unavailable };
}
