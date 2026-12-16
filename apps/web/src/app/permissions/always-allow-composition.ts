import type { AlwaysAllowed } from "@/features/organisation/application/always-allow-tool";
import type { AgentChangeFailure } from "@/features/organisation/application/revise-agent-from-browser";
import { alwaysAllowTarget, type Agent } from "@/features/organisation/domain/agent";
import type { Result } from "@/features/organisation/domain/result";
import { describeSetPermissionsFailure } from "@/features/organisation/ui/agent-levels-view";
import type { AlwaysAllowResult } from "@/features/agent-sessions/ui/always-allow-flow";
import type { GrantAgent } from "@/features/agent-sessions/ui/always-allow-view";

// Composition de « Toujours autoriser » (#207) : traduit l'Organisation (agent, résultat du cas
// d'usage) dans le vocabulaire du contexte « agent-sessions », qui ne connaît pas l'Organisation.

/**
 * L'agent vu par l'offre du bouton : sa règle est `alwaysAllowTarget` du domaine, celle-là même que
 * le cas d'usage applique à l'enregistrement.
 */
export const grantAgentOf = (agent: Agent): GrantAgent => ({
  name: agent.name,
  target: (tool) => {
    const granted = alwaysAllowTarget(agent, tool, undefined);
    if (!granted.ok) return null;
    // Skill (#209) : pas encore proposée par le bouton (offre et entrée de l'outil : interface web).
    if (granted.value.kind === "skill") return null;
    return granted.value.kind === "connector"
      ? { kind: "connector", connectorId: granted.value.connectorId }
      : { kind: "capability", capability: granted.value.capability };
  },
});

/**
 * Le cas d'usage de la session en « enregistrement du droit » : un refus devient une phrase lisible
 * (celle de la fiche de l'agent), jamais une exception.
 */
export const alwaysAllowAdapter =
  (
    session: {
      alwaysAllow(
        agentId: string,
        tool: string,
      ): Promise<Result<AlwaysAllowed, AgentChangeFailure>>;
    },
    agentName: string,
  ) =>
  async (agentId: string, tool: string): Promise<AlwaysAllowResult> => {
    const granted = await session.alwaysAllow(agentId, tool);
    return granted.ok
      ? { ok: true }
      : { ok: false, message: describeSetPermissionsFailure(granted.error, agentName) };
  };
