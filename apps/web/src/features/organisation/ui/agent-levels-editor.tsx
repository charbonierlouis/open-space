"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { AgentChangeFailure } from "../application/revise-agent-from-browser";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { Agent } from "../domain/agent";
import type { Result } from "../domain/result";
import type { ConnectorLevels, SkillLevel, SkillLevels } from "@open-space/shared/domain";
import { isUnrestrictedAgent } from "../domain/agent";
import type { ToolRef } from "../domain/tool";
import { capabilityLevelsOf, type CapabilityLevels } from "../domain/tool-policy";
import {
  connectorChoiceOptions,
  connectorRows,
  permissionChange,
  rebaseConnectorLevels,
  withConnectorChoice,
  type ConnectorChoice,
  type PermissionChange,
} from "./connector-levels-view";
import {
  focusAfterSkillRemoval,
  nextAnnouncement,
  type Announcement,
  rebaseSkillLevels,
  skillRemovedMessage,
  skillChoiceOptions,
  skillRows,
  withSkillLevel,
  withoutSkill,
} from "./skill-levels-view";
import {
  levelWarnings,
  describeSetPermissionsFailure,
  levelRows,
  permissionsSavedMessage,
  rebaseLevels,
  saveBlockedReason,
  withLevel,
} from "./agent-levels-view";

const field = `min-h-11 rounded-xl border border-[#D4D4DE] bg-white px-3 py-2 text-sm ${FOCUS_RING}`;
const primary = `min-h-11 rounded-xl bg-[#4F46E5] px-4 py-2 text-sm font-bold text-white hover:bg-[#4338CA] aria-disabled:cursor-not-allowed aria-disabled:opacity-50 ${FOCUS_RING}`;

/**
 * Réglage des droits d'un agent (#203, #207) : un sélecteur par capacité (agent restreint), un
 * sélecteur par connecteur de l'entreprise (tout agent), un avertissement quand « Modifier » ou
 * « Commandes » passe en automatique, « Enregistrer », confirmation (`role="status"`) et refus
 * (`role="alert"`). Toutes les règles viennent de `agent-levels-view` et `connector-levels-view`.
 */
export function AgentLevelsEditor({
  agent,
  connectors = [],
  retainedConnectorIds = [],
  setPermissions,
  onDirtyChange,
}: {
  agent: Agent;
  /** Outils de l'entreprise : une ligne par connecteur (les plugins et le navigateur sont ignorés). */
  connectors?: readonly ToolRef[];
  /** Connecteurs de l'entreprise sans ligne pour cet agent : leur niveau enregistré est conservé (#207). */
  retainedConnectorIds?: readonly string[];
  setPermissions: (change: PermissionChange) => Promise<Result<Agent, AgentChangeFailure>>;
  /** Le brouillon diffère-t-il des droits enregistrés ? (garde « modifications non enregistrées ») */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const uid = useId();
  const [draft, setDraft] = useState<CapabilityLevels>(() => capabilityLevelsOf(agent));
  // Les droits sur lesquels `draft` est basé : une relecture de l'agent en apporte de nouveaux.
  const [connectorDraft, setConnectorDraft] = useState<ConnectorLevels>(
    () => agent.connectorLevels ?? {},
  );
  const [skillDraft, setSkillDraft] = useState<SkillLevels>(() => agent.skillLevels ?? {});
  const [base, setBase] = useState(agent);
  if (base !== agent) {
    // Niveaux non touchés : nouvelle valeur ; niveaux touchés : la saisie reste (ajustement pendant le rendu).
    setDraft((current) => rebaseLevels(capabilityLevelsOf(base), current, agent));
    setConnectorDraft((current) =>
      rebaseConnectorLevels(base.connectorLevels, current, agent.connectorLevels, connectors),
    );
    setSkillDraft((current) => rebaseSkillLevels(base.skillLevels, current, agent.skillLevels));
    setBase(agent);
  }
  const restricted = !isUnrestrictedAgent(agent);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [removed, setRemoved] = useState<Announcement | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);

  const connectorList = connectorRows(connectors, connectorDraft);
  const warnings = restricted ? levelWarnings(agent, draft) : [];
  const blocked = restricted ? saveBlockedReason(draft) : null;
  const skillList = skillRows(skillDraft);
  const change = permissionChange(
    agent,
    draft,
    connectorDraft,
    connectors,
    retainedConnectorIds,
    skillDraft,
  );
  const dirty = change !== null;
  const disabled = pending || !dirty || blocked !== null;
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  // Après un retrait, la ligne (et son bouton focalisé) a disparu : le focus va sur une cible stable.
  const pendingFocus = useRef<ReturnType<typeof focusAfterSkillRemoval> | null>(null);
  useEffect(() => {
    const target = pendingFocus.current;
    if (target === null) return;
    pendingFocus.current = null;
    if (target.kind === "save") saveButton.current?.focus();
    else
      root.current
        ?.querySelector<HTMLElement>(`[data-skill-remove="${CSS.escape(target.name)}"]`)
        ?.focus();
  }, [skillDraft]);
  const warningId = (capability: string) => `${uid}-warning-${capability}`;

  const save = async () => {
    if (disabled || change === null) return;
    setPending(true);
    setDone(null);
    setRemoved(null);
    setFailure(null);
    const result = await setPermissions(change);
    setPending(false);
    if (result.ok) setDone(permissionsSavedMessage(agent.name));
    else setFailure(describeSetPermissionsFailure(result.error, agent.name));
  };

  return (
    <div ref={root} className="flex flex-col gap-3">
      {restricted && (
        <ul className="flex flex-col gap-2 text-sm text-[#4B4A55]">
          {levelRows(draft).map((row) => (
            <li key={row.capability} className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={`${uid}-${row.capability}`}>{row.label}</label>
              <select
                id={`${uid}-${row.capability}`}
                value={row.level}
                aria-describedby={
                  warnings.some((w) => w.capability === row.capability)
                    ? warningId(row.capability)
                    : undefined
                }
                onChange={(event) => {
                  setDone(null);
                  setRemoved(null);
                  setFailure(null);
                  setDraft(
                    withLevel(
                      draft,
                      row.capability,
                      event.target.value as CapabilityLevels["read"],
                    ),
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
      )}
      {connectorList.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-bold">Connecteurs</legend>
          <ul className="flex flex-col gap-2 text-sm text-[#4B4A55]">
            {connectorList.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor={`${uid}-connector-${row.id}`}>{row.name}</label>
                <select
                  id={`${uid}-connector-${row.id}`}
                  value={row.choice}
                  onChange={(event) => {
                    setDone(null);
                    setRemoved(null);
                    setFailure(null);
                    setConnectorDraft(
                      withConnectorChoice(
                        connectorDraft,
                        row.id,
                        event.target.value as ConnectorChoice,
                      ),
                    );
                  }}
                  className={field}
                >
                  {connectorChoiceOptions().map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
      {skillList.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-bold">Skills</legend>
          <ul className="flex flex-col gap-2 text-sm text-[#4B4A55]">
            {skillList.map((row) => (
              <li key={row.name} className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor={`${uid}-skill-${row.name}`}>{row.name}</label>
                <span className="flex flex-wrap items-center gap-2">
                  <select
                    id={`${uid}-skill-${row.name}`}
                    value={row.level}
                    onChange={(event) => {
                      setDone(null);
                      setRemoved(null);
                      setFailure(null);
                      setSkillDraft(
                        withSkillLevel(skillDraft, row.name, event.target.value as SkillLevel),
                      );
                    }}
                    className={field}
                  >
                    {skillChoiceOptions().map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    data-skill-remove={row.name}
                    aria-label={`Retirer le réglage de ${row.name}`}
                    onClick={() => {
                      setDone(null);
                      setFailure(null);
                      setSkillDraft(withoutSkill(skillDraft, row.name));
                      setRemoved(nextAnnouncement(removed, skillRemovedMessage(row.name)));
                      pendingFocus.current = focusAfterSkillRemoval(skillList, row.name);
                    }}
                    className={`min-h-11 rounded-xl border border-[#D4D4DE] bg-white px-3 py-2 text-sm font-bold hover:bg-zinc-50 ${FOCUS_RING}`}
                  >
                    Retirer
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
      {/* Région présente dès le rendu : un avertissement qui apparaît est annoncé. */}
      <div aria-live="polite" className="flex flex-col gap-1 text-sm font-medium text-[#78350F]">
        {warnings.map((warning) => (
          <p key={warning.capability} id={warningId(warning.capability)}>
            {warning.message}
          </p>
        ))}
        {removed && (
          <p key={removed.count} className="sr-only">
            {removed.message}
          </p>
        )}
      </div>
      {blocked && (
        <p id={`${uid}-blocked`} className="text-sm text-[#78350F]">
          {blocked}
        </p>
      )}
      <div>
        <button
          ref={saveButton}
          type="button"
          aria-disabled={disabled}
          aria-describedby={blocked ? `${uid}-blocked` : undefined}
          onClick={save}
          className={primary}
        >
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
