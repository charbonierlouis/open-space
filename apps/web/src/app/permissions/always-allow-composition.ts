import type { AlwaysAllowed } from "@/features/organisation/application/always-allow-tool";
import type { AgentChangeFailure } from "@/features/organisation/application/revise-agent-from-browser";
import { isCeoAgent } from "@/features/organisation/domain/ceo";
import { isUnrestrictedAgent, type Agent } from "@/features/organisation/domain/agent";
import type { Result } from "@/features/organisation/domain/result";
import { capabilityLevelsOf } from "@/features/organisation/domain/tool-policy";
import { describeSetPermissionsFailure } from "@/features/organisation/ui/agent-levels-view";
import type { AlwaysAllowResult } from "@/features/agent-sessions/ui/always-allow-flow";
import type { GrantAgent } from "@/features/agent-sessions/ui/always-allow-view";

// Composition de « Toujours autoriser » (#207) : traduit l'Organisation (agent, résultat du cas
// d'usage) dans le vocabulaire du contexte « agent-sessions », qui ne connaît pas l'Organisation.

/** L'agent vu par la règle d'offre : CEO, restreint ou non, niveaux de ses capacités. */
export const grantAgentOf = (agent: Agent): GrantAgent => ({
  name: agent.name,
  isCeo: isCeoAgent(agent),
  restricted: !isUnrestrictedAgent(agent),
  capabilityLevels: capabilityLevelsOf(agent),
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
