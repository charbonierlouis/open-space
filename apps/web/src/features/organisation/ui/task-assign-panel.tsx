"use client";

import { useId } from "react";
import { FloatingPanel } from "@/shared/ui/floating-panel";
import { AssigneeChoices } from "./assignee-choices";
import type { GroupChoice } from "./agent-groups-view";
import type { Anchor } from "./task-board-state";
import type { AgentChoice, AssignPrompt } from "./task-assign-view";

/**
 * « À qui la confier ? » : panneau près de la carte (bouton « Confier à… », utilisable au clavier) ou du
 * point de dépôt (glisser-déposer). Échap le ferme sans rien changer.
 */
export function TaskAssignPanel({
  anchor,
  prompt,
  choices,
  groups,
  groupsUnavailable,
  fromDrop,
  pending,
  onChoose,
  onChooseGroup,
  onClose,
}: {
  anchor: Anchor;
  prompt: AssignPrompt;
  choices: readonly AgentChoice[];
  groups: readonly GroupChoice[];
  groupsUnavailable: boolean;
  fromDrop: boolean;
  pending: boolean;
  onChoose: (agentId: string) => void;
  onChooseGroup: (groupId: string) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  return (
    <FloatingPanel anchor={anchor} label={prompt.title} onClose={onClose} className="w-[19rem] p-3">
      <h3 id={titleId} className="px-1 pt-1 text-base font-bold">
        {prompt.title}
      </h3>
      <p className="mb-2 px-1 text-xs text-muted">{prompt.subtitle}</p>
      <AssigneeChoices
        groups={groups}
        groupsUnavailable={groupsUnavailable}
        choices={choices}
        empty={prompt.empty}
        disabled={pending}
        onChoose={onChoose}
        onChooseGroup={onChooseGroup}
      />
      {fromDrop && (
        <p className="mt-2 px-1 text-xs text-muted">
          Au clavier : « Confier à… » sur la carte fait la même chose.
        </p>
      )}
    </FloatingPanel>
  );
}
