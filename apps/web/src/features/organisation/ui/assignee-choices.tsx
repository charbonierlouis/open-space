"use client";

import { useEffect, useId, useRef, type KeyboardEvent } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { AgentChoiceList } from "./agent-choice-list";
import type { GroupChoice } from "./agent-groups-view";
import { moveChoice, type AgentChoice } from "./task-assign-view";

const heading = "px-1 text-xs font-bold text-muted";

/** Les groupes du bureau : flèches, Début et Fin ; un groupe vide se lit mais ne se choisit pas. */
function GroupChoiceList({
  groups,
  labelledBy,
  disabled,
  autoFocus,
  onChoose,
}: {
  groups: readonly GroupChoice[];
  labelledBy: string;
  disabled: boolean;
  autoFocus: boolean;
  onChoose: (groupId: string) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    if (autoFocus) refs.current[groups.findIndex((group) => !group.disabled)]?.focus();
    // Au montage seulement : une relecture des groupes ne reprend pas le focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = refs.current.findIndex((button) => button === document.activeElement);
    const next = moveChoice({ index: Math.max(index, 0), count: groups.length, key: event.key });
    if (next === null) return;
    event.preventDefault();
    refs.current[next]?.focus();
  };
  return (
    <div
      role="group"
      aria-labelledby={labelledBy}
      onKeyDown={onKeyDown}
      className="flex flex-col gap-1.5"
    >
      {groups.map((group, index) => (
        <button
          key={group.groupId}
          ref={(element) => {
            refs.current[index] = element;
          }}
          type="button"
          disabled={disabled}
          aria-disabled={group.disabled ? true : undefined}
          onClick={() => {
            if (!group.disabled) onChoose(group.groupId);
          }}
          className={`min-h-12 rounded-xl border px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING} ${
            group.disabled
              ? "cursor-not-allowed border-dashed border-line-strong"
              : "border-line hover:bg-surface2"
          }`}
        >
          <span
            className={`block text-sm font-bold break-words ${group.disabled ? "text-muted" : ""}`}
          >
            {group.name}
            {group.current && <span className="font-medium text-muted"> (actuel)</span>}
          </span>{" "}
          <span
            className={`block text-xs ${group.tone === "success" ? "text-success" : "text-warning"}`}
          >
            {group.text}
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * À qui confier (#416) : les groupes du bureau d'abord (le premier agent libre prend la tâche), puis ses
 * agents, sous deux titres distincts. Sans groupe dans ce bureau, seule la liste des agents s'affiche.
 */
export function AssigneeChoices({
  groups,
  groupsUnavailable,
  choices,
  empty,
  disabled,
  autoFocus = true,
  onChoose,
  onChooseGroup,
}: {
  groups: readonly GroupChoice[];
  groupsUnavailable: boolean;
  choices: readonly AgentChoice[];
  /** Message à la place des agents quand le bureau n'en a aucun. */
  empty: string | null;
  disabled: boolean;
  autoFocus?: boolean;
  onChoose: (agentId: string) => void;
  onChooseGroup: (groupId: string) => void;
}) {
  const uid = useId();
  const groupFirst = groups.some((group) => !group.disabled);
  return (
    <div className="flex flex-col gap-2">
      {groupsUnavailable && (
        <p className="rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning">
          Groupes indisponibles : vérifiez votre connexion.
        </p>
      )}
      {groups.length > 0 && (
        <>
          <p id={`${uid}-groups`} className={heading}>
            Groupes · le premier agent libre la prend
          </p>
          <GroupChoiceList
            groups={groups}
            labelledBy={`${uid}-groups`}
            disabled={disabled}
            autoFocus={autoFocus && groupFirst}
            onChoose={onChooseGroup}
          />
          <p className={`${heading} mt-1`}>Agents du bureau</p>
        </>
      )}
      {empty ? (
        <p className="rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning">{empty}</p>
      ) : (
        <AgentChoiceList
          choices={choices}
          label="Agents du bureau"
          disabled={disabled}
          autoFocus={autoFocus && !groupFirst}
          suggest={!groupFirst}
          onChoose={onChoose}
        />
      )}
    </div>
  );
}
