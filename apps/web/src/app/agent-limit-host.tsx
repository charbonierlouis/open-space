"use client";

import { useMemo } from "react";
import { AgentLimitSettingSection } from "@/features/organisation/ui/agent-limit-setting-section";
import { useCompany } from "@/features/organisation/ui/company-provider";
import { useLiveWork } from "./live-work-provider";
import { limitThenDispatch } from "./task-actions";

/**
 * Réglage « Agents au travail en même temps » relié à l'entreprise et au travail en direct : une place
 * de plus sert aussitôt aux tâches en attente. Ne dépend pas d'un ordinateur relié.
 */
export function AgentLimitHost() {
  const { state, setAgentLimit } = useCompany();
  const { requestDispatch, computerCapacity } = useLiveWork();
  const save = useMemo(
    () => limitThenDispatch(setAgentLimit, requestDispatch),
    [setAgentLimit, requestDispatch],
  );
  if (state.status !== "ready") return null;
  return (
    <AgentLimitSettingSection
      value={state.company.maxConcurrentAgents}
      computerCapacity={computerCapacity}
      onSave={save}
    />
  );
}
