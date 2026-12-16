"use client";

import { useId, useState } from "react";
import type { AgentChangeFailure } from "../application/revise-agent-from-browser";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { Agent } from "../domain/agent";
import type { Result } from "../domain/result";
import { capabilityLevelsOf, type CapabilityLevels } from "../domain/tool-policy";
import {
  autoWarnings,
  describeSetPermissionsFailure,
  isDirty,
  levelRows,
  permissionsSavedMessage,
  saveBlockedReason,
  withLevel,
} from "./agent-levels-view";

const field = `min-h-11 rounded-xl border border-[#D4D4DE] bg-white px-3 py-2 text-sm ${FOCUS_RING}`;
const primary = `min-h-11 rounded-xl bg-[#4F46E5] px-4 py-2 text-sm font-bold text-white hover:bg-[#4338CA] aria-disabled:cursor-not-allowed aria-disabled:opacity-50 ${FOCUS_RING}`;

/**
 * Réglage des droits d'un agent restreint (#203) : un sélecteur par capacité, un avertissement quand
 * « Modifier » ou « Commandes » passe en automatique, « Enregistrer », confirmation (`role="status"`)
 * et refus (`role="alert"`). Toutes les règles viennent de `agent-levels-view`.
 */
export function AgentLevelsEditor({
  agent,
  setPermissions,
}: {
  agent: Agent;
  setPermissions: (levels: CapabilityLevels) => Promise<Result<Agent, AgentChangeFailure>>;
}) {
  const uid = useId();
  const [draft, setDraft] = useState<CapabilityLevels>(() => capabilityLevelsOf(agent));
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const warnings = autoWarnings(agent, draft);
  const blocked = saveBlockedReason(draft);
  const disabled = pending || !isDirty(agent, draft) || blocked !== null;

  const save = async () => {
    if (disabled) return;
    setPending(true);
    setDone(null);
    setFailure(null);
    const result = await setPermissions(draft);
    setPending(false);
    if (result.ok) setDone(permissionsSavedMessage(agent.name));
    else setFailure(describeSetPermissionsFailure(result.error, agent.name));
  };

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2 text-sm text-[#4B4A55]">
        {levelRows(draft).map((row) => (
          <li key={row.capability} className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor={`${uid}-${row.capability}`}>{row.label}</label>
            <select
              id={`${uid}-${row.capability}`}
              value={row.level}
              onChange={(event) => {
                setDone(null);
                setDraft(
                  withLevel(draft, row.capability, event.target.value as CapabilityLevels["read"]),
                );
              }}
              className={field}
            >
              {row.options.map((option) => (
                <option key={option.level} value={option.level}>
                  {option.label}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      {warnings.length > 0 && (
        <div role="note" className="flex flex-col gap-1 text-sm font-medium text-[#78350F]">
          {warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
        </div>
      )}
      {blocked && <p className="text-sm text-[#78350F]">{blocked}</p>}
      <div>
        <button type="button" aria-disabled={disabled} onClick={save} className={primary}>
          {pending ? "Enregistrement…" : "Enregistrer"}
        </button>
      </div>
      {failure && (
        <p role="alert" className="text-sm font-medium text-red-700">
          <span>{failure}</span>
        </p>
      )}
      <p role="status" className={done ? "text-sm font-medium text-[#065F46]" : "sr-only"}>
        {done}
      </p>
    </div>
  );
}
