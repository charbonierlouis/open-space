"use client";

import { useId } from "react";
import { FloatingPanel } from "@/shared/ui/floating-panel";
import { AgentChoiceList } from "./agent-choice-list";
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
  fromDrop,
  pending,
  onChoose,
  onClose,
}: {
  anchor: Anchor;
  prompt: AssignPrompt;
  choices: readonly AgentChoice[];
  fromDrop: boolean;
  pending: boolean;
  onChoose: (agentId: string) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  return (
    <FloatingPanel anchor={anchor} label={prompt.title} onClose={onClose} className="w-[19rem] p-3">
      <h3 id={titleId} className="px-1 pt-1 text-base font-bold">
        {prompt.title}
      </h3>
      <p className="mb-2 px-1 text-xs text-[#4B4A55]">{prompt.subtitle}</p>
      {prompt.empty ? (
        <p className="rounded-xl bg-[#FFFBEB] px-3 py-2 text-sm text-[#78350F]">{prompt.empty}</p>
      ) : (
        <AgentChoiceList
          choices={choices}
          label={prompt.title}
          disabled={pending}
          onChoose={onChoose}
        />
      )}
      {fromDrop && (
        <p className="mt-2 px-1 text-xs text-[#4B4A55]">
          Au clavier : « Confier à… » sur la carte fait la même chose.
        </p>
      )}
    </FloatingPanel>
  );
}
