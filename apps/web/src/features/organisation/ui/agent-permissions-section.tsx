"use client";

import { useId, useRef, useState } from "react";
import type { AgentCapability } from "@open-space/shared/domain";
import type { AgentChangeFailure } from "../application/revise-agent-from-browser";
import { isUnrestrictedAgent, type Agent } from "../domain/agent";
import type { Result } from "../domain/result";
import { agentPermissions, OUTDATED_ASSISTANT_NOTICE } from "./agent-permissions-view";
import { useAssistantRestrictsAtSource } from "./assistant-restriction-context";
import { useOrganisation } from "./organisation-provider";
import { RestrictAgentPanel } from "./restrict-agent-panel";
import { restrictedMessage } from "./restrict-agent-view";

/**
 * Section « Ce que X peut faire » de la fiche d'un agent (#69) : une ligne par capacité, dite en
 * toutes lettres (« Automatique », « Vous demande avant », « Jamais »), et un avertissement quand
 * l'assistant connecté est trop ancien pour refuser à la source. Les capacités se choisissent à
 * l'embauche ; un agent d'avant les permissions peut être restreint (« Restreindre », #185). Le CEO
 * n'a pas cette section.
 */
export function AgentPermissionsSection({ agent }: { agent: Agent }) {
  const { restrictAgent } = useOrganisation();
  const restrictsAtSource = useAssistantRestrictsAtSource();
  return (
    <AgentPermissionsPanel
      agent={agent}
      restrictsAtSource={restrictsAtSource}
      restrict={(capabilities) => restrictAgent(agent.id, capabilities)}
    />
  );
}

/** La section, sans dépendance au contexte : testée telle quelle dans un vrai navigateur. */
export function AgentPermissionsPanel({
  agent,
  restrictsAtSource,
  restrict,
}: {
  agent: Agent;
  restrictsAtSource: boolean;
  restrict: (
    capabilities: readonly AgentCapability[],
  ) => Promise<Result<Agent, AgentChangeFailure>>;
}) {
  const uid = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const [done, setDone] = useState<string | null>(null);
  const view = agentPermissions(agent);
  if (view === null) return null;
  const outdated = !restrictsAtSource && agent.requestableTools !== undefined;
  return (
    <section aria-labelledby={`${uid}-title`} className="flex flex-col gap-3">
      <h3 id={`${uid}-title`} ref={title} tabIndex={-1} className="text-sm font-bold outline-none">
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
      {isUnrestrictedAgent(agent) && (
        <RestrictAgentPanel
          agent={agent}
          restrict={restrict}
          onRestricted={() => {
            setDone(restrictedMessage(agent.name));
            title.current?.focus();
          }}
        />
      )}
      <p role="status" className={done ? "text-sm font-medium text-[#065F46]" : "sr-only"}>
        {done}
      </p>
      {outdated && (
        <p role="note" className="text-sm text-[#78350F]">
          {OUTDATED_ASSISTANT_NOTICE}
        </p>
      )}
    </section>
  );
}
