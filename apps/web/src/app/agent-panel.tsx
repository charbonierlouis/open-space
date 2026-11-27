"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AgentLivePanel } from "@/features/agent-sessions/ui/agent-live-panel";
import { agentLiveView, confirmInterrupt } from "@/features/agent-sessions/ui/agent-live-view";
import { AgentTabs } from "@/features/agent-sessions/ui/agent-tabs";
import type { Agent } from "@/features/organisation/domain/agent";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import { useLiveWork } from "./live-work-provider";

/**
 * Fiche d'un agent dans le tiroir « Mon équipe » : onglets « En direct » et « Fiche ». Seul endroit
 * qui réunit l'agent, ses tâches (`organisation`) et son travail en direct (`agent-sessions`).
 * `sheet` est la fiche actuelle, gardée montée sous l'onglet « Fiche » (sa saisie n'est pas perdue).
 */
export function AgentPanel({
  agent,
  sheet,
  hidden,
  onOpenTasks,
}: {
  agent: Agent;
  sheet: ReactNode;
  /** La confirmation du renvoi est affichée par-dessus. */
  hidden: boolean;
  /** Ouvre la fenêtre Tâches (depuis « Voir dans les tâches » et « Lui confier une tâche »). */
  onOpenTasks: () => void;
}) {
  const { tasks, offices } = useOrganisation();
  const { activities, journals, linked, interrupt } = useLiveWork();
  const [tab, setTab] = useState("live");
  // « depuis N min » se rafraîchit toutes les 30 s.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const panelTasks = useMemo(
    () =>
      tasks.map((task) => ({
        id: task.id,
        title: task.title,
        description: task.description,
        status: task.status,
        agentId: task.agentId,
        updatedAt: task.updatedAt,
        ...(task.usage ? { durationMs: task.usage.durationMs } : {}),
      })),
    [tasks],
  );
  const journal = journals[agent.id];
  const activity = activities[agent.id];
  const view = agentLiveView({
    agentId: agent.id,
    name: agent.name,
    officeName: offices.find((office) => office.id === agent.officeId)?.name ?? "bureau",
    tasks: panelTasks,
    activity,
    linked,
    now: now,
    startedAt: journal?.entries.find((entry) => entry.kind === "started")?.at,
  });

  if (hidden) return <div hidden>{sheet}</div>;
  return (
    <div className="pt-14">
      {tab === "live" && (
        <p className="mx-4 mb-3">
          <span className="block text-xl font-bold break-words">{agent.name}</span>
          <span className="block text-sm text-[#55546A]">{agent.role}</span>
        </p>
      )}
      <AgentTabs
        selected={tab}
        onSelect={setTab}
        tabs={[
          {
            id: "live",
            label: "En direct",
            panel: (
              <AgentLivePanel
                name={agent.name}
                view={view}
                entries={journal?.entries ?? []}
                onViewTasks={onOpenTasks}
                onAssignTask={onOpenTasks}
                onInterrupt={() => {
                  const result = confirmInterrupt(agent.id, interrupt);
                  return result.sent ? null : result.message;
                }}
              />
            ),
          },
          { id: "sheet", label: "Fiche", panel: sheet },
        ]}
      />
    </div>
  );
}
