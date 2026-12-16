import type { ToolProbeOutcome } from "@open-space/shared/domain";

/**
 * Réponse à la détection d'une adresse (#192 `tools.probed`) : les issues du bridge, plus trois issues
 * propres au lien : `not_linked` (rien n'est parti, ou le lien est perdu), `timeout` (aucune réponse) et
 * `failed` (le bridge a refusé la demande par une erreur).
 */
export type ProbeAnswer =
  | {
      readonly outcome: Extract<ToolProbeOutcome, "open">;
      readonly transport: "http" | "sse";
      readonly serverName?: string;
    }
  | {
      readonly outcome: Extract<ToolProbeOutcome, "oauth" | "key_required">;
      readonly transport?: "http" | "sse";
    }
  | {
      readonly outcome:
        | Exclude<ToolProbeOutcome, "open" | "oauth" | "key_required">
        | "not_linked"
        | "timeout"
        | "failed";
    };

/**
 * Port vers la détection d'un serveur MCP à partir de son adresse (le bridge, derrière une couche
 * anti-corruption). Ne rejette jamais : toute panne est une issue.
 */
export interface ToolProbeBridge {
  probe(url: string): Promise<ProbeAnswer>;
}
