"use client";

import { useId } from "react";
import type { Agent } from "../domain/agent";
import { agentPermissions, OUTDATED_ASSISTANT_NOTICE } from "./agent-permissions-view";
import { useAssistantRestrictsAtSource } from "./assistant-restriction-context";

/**
 * Section « Ce que X peut faire » de la fiche d'un agent (#69) : une ligne par capacité, dite en
 * toutes lettres (« Automatique », « Vous demande avant », « Jamais »), et un avertissement quand
 * l'assistant connecté est trop ancien pour refuser à la source. Lecture seule : les capacités se
 * choisissent à l'embauche. Le CEO n'a pas cette section.
 */
export function AgentPermissionsSection({ agent }: { agent: Agent }) {
  const uid = useId();
  const restrictsAtSource = useAssistantRestrictsAtSource();
  const view = agentPermissions(agent);
  if (view === null) return null;
  const outdated = !restrictsAtSource && agent.requestableTools !== undefined;
  return (
    <section aria-labelledby={`${uid}-title`} className="flex flex-col gap-3">
      <h3 id={`${uid}-title`} className="text-sm font-bold">
        Ce que {agent.name} peut faire
      </h3>
      {view.rows.length > 0 && (
        <ul className="flex flex-col gap-1.5 text-sm text-[#4B4A55]">
          {view.rows.map((row) => (
            <li key={row.capability} className="flex flex-wrap items-center justify-between gap-2">
              <span>{row.label}</span>
              <span className="rounded-full bg-[#EEF2FF] px-2.5 py-1 text-xs font-bold text-[#3730A3]">
                {row.status}
              </span>
            </li>
          ))}
        </ul>
      )}
      {view.notice && (
        <p role="note" className="text-sm text-[#78350F]">
          {view.notice}
        </p>
      )}
      {outdated && (
        <p role="note" className="text-sm text-[#78350F]">
          {OUTDATED_ASSISTANT_NOTICE}
        </p>
      )}
    </section>
  );
}
