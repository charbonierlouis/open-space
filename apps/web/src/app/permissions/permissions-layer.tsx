"use client";

import type { RefObject } from "react";
import type { Agent } from "@/features/organisation/domain/agent";
import { AgentDot } from "@/features/organisation/ui/agent-dot";
import { toAvatar } from "@/features/organisation/ui/office-cards-view";
import { CAPABILITY_LABELS } from "@/features/organisation/ui/capability-labels";
import { useCompanyTools } from "@/features/organisation/ui/use-company-tools";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import type { Requester } from "@/features/agent-sessions/ui/permission-view";
import { alwaysAllowOffer } from "@/features/agent-sessions/ui/always-allow-view";
import { PermissionsLayer as AgentPermissionsLayer } from "@/features/agent-sessions/ui/permissions-layer";
import { useLiveWork } from "../live-work-provider";
import { alwaysAllowAdapter, grantAgentOf } from "./always-allow-composition";

const UNKNOWN = { initial: "?", color: "#5B5A66", background: "#F4F4F5" };

/**
 * Composition : croise la demande (agent-sessions) avec l'agent et son bureau (organisation).
 * Un agent inconnu garde un nom neutre.
 */
export function PermissionsLayer({
  blocked,
  tasksRef,
}: {
  blocked: boolean;
  tasksRef: RefObject<HTMLElement | null>;
}) {
  const { permissions, answerPermission, alwaysAllowRaisesSession, skillLevelsSupported } =
    useLiveWork();
  const organisation = useOrganisation();
  const { offices, agentsByOffice } = organisation;
  // Les outils de l'entreprise (#207) nomment le connecteur d'une demande et écartent plugin et navigateur.
  const { state: companyTools } = useCompanyTools();

  const find = (agentId: string) => {
    for (const office of offices) {
      const agent: Agent | undefined = agentsByOffice[office.id]?.find((a) => a.id === agentId);
      if (agent) return { agent, office };
    }
    return null;
  };

  const requesterOf = (agentId: string): Requester => {
    const found = find(agentId);
    if (!found) return { name: "Un agent", role: "", officeName: "", ...UNKNOWN };
    const { agent, office } = found;
    return {
      name: agent.name,
      role: agent.role,
      officeName: office.name,
      initial: toAvatar(agent).initial,
      color: agent.appearance.color,
    };
  };

  const renderAvatar = (agentId: string) => {
    const found = find(agentId);
    const avatar = found ? toAvatar(found.agent) : null;
    return (
      <AgentDot
        initial={avatar?.initial ?? UNKNOWN.initial}
        color={found?.agent.appearance.color ?? UNKNOWN.color}
        background={avatar?.background ?? UNKNOWN.background}
        size="md"
      />
    );
  };

  return (
    <AgentPermissionsLayer
      blocked={blocked}
      permissions={permissions}
      answerPermission={answerPermission}
      requesterOf={requesterOf}
      renderAvatar={renderAvatar}
      fallbackFocusRef={tasksRef}
      sessionRaised={alwaysAllowRaisesSession}
      alwaysAllowOffer={(request) =>
        alwaysAllowOffer({
          tool: request.tool,
          input: request.input,
          agent: (() => {
            const found = find(request.agentId);
            return found ? grantAgentOf(found.agent) : null;
          })(),
          companyTools: companyTools.status === "ready" ? companyTools.tools : null,
          capabilityLabels: CAPABILITY_LABELS,
          skillLevelsSupported,
        })
      }
      alwaysAllow={(agentId, tool, skill) =>
        alwaysAllowAdapter(organisation, find(agentId)?.agent.name ?? "L'agent")(
          agentId,
          tool,
          skill,
        )
      }
    />
  );
}
