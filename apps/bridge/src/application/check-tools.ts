import { BROWSER_TOOL_ID } from "@open-space/shared/domain";
import type { ToolLinkReport } from "../domain/tools/link-status";
import type { ToolRef } from "../domain/tools/tool-ref";
import type { ToolHealth } from "./tool-health";
import type { ToolInspector } from "./tool-inspector";

/** Vue minimale des demandes de liaison en attente (implémentée par `LinkTool`). */
export interface AwaitingLinks {
  isAwaiting(toolId: string, fingerprint: string): boolean;
  /** La page de connexion du service est ouverte (OAuth, #191). */
  isConnecting(toolId: string, fingerprint: string): boolean;
}

/**
 * État de liaison de références (`tools.check`) : SANS effet de bord (ni invite, ni écriture, ni
 * événement). La réponse n'est adressée qu'à l'émetteur de la commande.
 */
export class CheckTools {
  constructor(
    private readonly inspector: ToolInspector,
    private readonly links: AwaitingLinks,
    private readonly health: ToolHealth,
  ) {}

  execute(refs: readonly ToolRef[]): ToolLinkReport[] {
    return refs.map((ref) => {
      const inspection = this.inspector.inspect(ref);
      if (inspection.outcome === "unusable") return inspection.report;
      if (inspection.outcome === "browser") {
        // Présence de l'exécutable seulement : rien n'est lancé. Un lancement raté (mémorisé) s'y
        // ajoute ; téléchargement en attente d'accord ?
        if (inspection.report.status === "linked") {
          const failure = this.health.get(BROWSER_TOOL_ID);
          if (failure !== undefined) return { toolId: inspection.tool.id, status: failure };
        }
        return inspection.report.status !== "linked" &&
          this.links.isAwaiting(inspection.tool.id, "")
          ? { toolId: inspection.tool.id, status: "awaiting_local_approval" }
          : inspection.report;
      }
      if (this.links.isConnecting(inspection.tool.id, inspection.fingerprint)) {
        return { toolId: inspection.tool.id, status: "connecting" };
      }
      if (inspection.report.status === "linked") {
        const failure = this.health.get(inspection.key);
        return failure === undefined
          ? inspection.report
          : { toolId: inspection.tool.id, status: failure };
      }
      if (this.links.isAwaiting(inspection.tool.id, inspection.fingerprint)) {
        return { toolId: inspection.tool.id, status: "awaiting_local_approval" };
      }
      return inspection.report;
    });
  }
}
