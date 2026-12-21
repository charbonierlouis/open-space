import { mcpServerOfTool, type ClaudeConnector } from "@open-space/shared/domain";
import type { ConnectorTrustOutcome } from "@/features/organisation/application/claude-connectors-bridge";
import { connectorTrustTarget } from "@/features/organisation/domain/connector-trust";
import { describeTrustFailure } from "@/features/organisation/ui/claude-connectors-view";
import type {
  ConnectorTrustOffer,
  ConnectorTrustResult,
} from "@/features/agent-sessions/ui/connector-trust-flow";

// Composition de « Toujours autoriser ce connecteur » (#298) : traduit l'Organisation (connecteurs de
// Claude Code, issue du bridge) dans le vocabulaire du contexte « agent-sessions », qui ne la connaît pas.

/**
 * Le bouton d'une demande, ou `null` : version négociée inférieure à 28, outil qui n'est pas celui d'un
 * connecteur, connecteur inconnu, géré par l'organisation ou déjà autorisé automatiquement.
 */
export function connectorTrustOffer(args: {
  tool: string;
  connectors: readonly ClaudeConnector[] | null;
  supported: boolean;
}): ConnectorTrustOffer | null {
  if (!args.supported) return null;
  const server = mcpServerOfTool(args.tool);
  if (server === undefined) return null;
  const connector = connectorTrustTarget(args.connectors, server);
  if (connector === null) return null;
  return {
    connector,
    buttonLabel: "Toujours autoriser ce connecteur",
    announcement: `Connecteur ${connector} autorisé automatiquement`,
    hint: `Les agents utiliseront ${connector} sans vous demander, y compris pour modifier, dans toutes leurs tâches. Un accord vous sera demandé sur votre ordinateur.`,
  };
}

/** L'activation (jamais la désactivation) devient un résultat lisible : un refus est une phrase, jamais une exception. */
export const trustAdapter =
  (trust: (name: string, trusted: boolean) => Promise<ConnectorTrustOutcome>) =>
  async (name: string): Promise<ConnectorTrustResult> => {
    const outcome = await trust(name, true);
    return outcome.ok
      ? { ok: true }
      : { ok: false, message: describeTrustFailure(outcome.reason, name) };
  };
