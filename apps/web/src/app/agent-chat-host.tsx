"use client";

import { useEffect, useState } from "react";
import type { Agent } from "@/features/organisation/domain/agent";
import { workingOnNotice, type AgentChatAccess } from "@/features/organisation/domain/agent-chat";
import { AgentChatPanel } from "@/features/organisation/ui/agent-chat-panel";
import { useAgentChat } from "./agent-chat-provider";

/** La discussion d'un agent, branchée sur son cas d'usage. Montée à l'ouverture. */
export function AgentChatHost({
  agent,
  officeName,
  tasks,
  access,
  onClose,
}: {
  agent: Agent;
  officeName: string;
  tasks: readonly { agentId: string | null; title: string; status: string }[];
  access: AgentChatAccess;
  onClose: () => void;
}) {
  const { state, actions } = useAgentChat(agent.id);
  const { reload } = actions;
  // La conversation est relue à chaque ouverture.
  useEffect(() => reload(), [reload]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const [timeZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);

  return (
    <AgentChatPanel
      agent={agent}
      officeName={officeName}
      state={state}
      actions={actions}
      access={access}
      busyNotice={workingOnNotice(
        agent.name,
        tasks.filter((task) => task.agentId === agent.id),
      )}
      now={now}
      timeZone={timeZone}
      onClose={onClose}
    />
  );
}
