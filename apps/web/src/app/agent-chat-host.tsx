"use client";

import { useEffect, useState } from "react";
import type { Agent } from "@/features/organisation/domain/agent";
import {
  taskDraftFromChat,
  workingOnNotice,
  type AgentChatAccess,
  type AgentChatTaskDraft,
} from "@/features/organisation/domain/agent-chat";
import { AgentChatPanel } from "@/features/organisation/ui/agent-chat-panel";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import { TaskFormDialog } from "@/features/organisation/ui/task-form-dialog";
import { assignedMessage } from "@/features/organisation/ui/agent-groups-view";
import { describeTaskFailure } from "@/features/organisation/ui/task-board-state";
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

  const { offices, createTask } = useOrganisation();
  const [draft, setDraft] = useState<AgentChatTaskDraft | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { officeId } = agent;
  const proposal = officeId === null ? null : taskDraftFromChat(state.messages, agent.name);

  const create = async (officeId: string, values: { title: string; description: string }) => {
    setPending(true);
    const done = await createTask({
      officeId,
      title: values.title,
      description: values.description,
      agentId: agent.id,
    });
    setPending(false);
    if (!done.ok) return setError(describeTaskFailure(done.error));
    setDraft(null);
    setNotice(assignedMessage(done.value.title, { agent: agent.name }));
  };

  return (
    <>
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
        notice={notice}
        makingTask={draft !== null}
        onMakeTask={
          proposal
            ? () => {
                setError(null);
                setNotice(null);
                setDraft(proposal);
              }
            : undefined
        }
      />
      {draft && officeId !== null && (
        <TaskFormDialog
          mode="create"
          offices={offices}
          initial={{ ...draft, officeId }}
          choicesFor={() => []}
          preset={{ agentId: agent.id, agentName: agent.name, truncated: draft.truncated }}
          pending={pending}
          error={error}
          onSubmit={(values) => void create(officeId, values)}
          onClose={() => setDraft(null)}
        />
      )}
    </>
  );
}
