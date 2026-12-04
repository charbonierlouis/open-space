import type { ToolLinkReport } from "./link-status";

/**
 * L'état de liaison d'un outil a changé ou vient d'être décidé (demande en attente d'accord local,
 * liaison faite ou refusée, clé refusée, serveur injoignable). Diffusé à toutes les connexions.
 */
export interface ToolStatusChanged {
  kind: "ToolStatusChanged";
  report: ToolLinkReport;
}

export type ToolEvent = ToolStatusChanged;
