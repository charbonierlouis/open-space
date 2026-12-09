import type { ClaudeUsage } from "@open-space/shared/domain";

/**
 * L'utilisation de Claude a changé (jamais pour `observedAt` seul) ou est rejouée à une connexion qui
 * vient de s'authentifier. Diffusé à toutes les connexions de version ≥ 14 ; jamais relayé au serveur.
 */
export interface ClaudeUsageChanged {
  kind: "ClaudeUsageChanged";
  usage: ClaudeUsage;
}

export type UsageEvent = ClaudeUsageChanged;
