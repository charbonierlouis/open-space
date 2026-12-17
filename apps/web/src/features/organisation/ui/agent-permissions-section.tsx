"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { AgentCapability } from "@open-space/shared/domain";
import type { AgentChangeFailure } from "../application/revise-agent-from-browser";
import { isUnrestrictedAgent, type Agent } from "../domain/agent";
import type { Result } from "../domain/result";
import type { ToolRef } from "../domain/tool";
import { connectorScopeOf, type PermissionChange } from "./connector-levels-view";
import { useCompanyTools } from "./use-company-tools";
import { agentPermissions, OUTDATED_ASSISTANT_NOTICE } from "./agent-permissions-view";
import { useAssistantRestrictsAtSource } from "./assistant-restriction-context";
import { useOrganisation } from "./organisation-provider";
import { AgentLevelsEditor } from "./agent-levels-editor";
import { RestrictAgentPanel } from "./restrict-agent-panel";
import { restrictedMessage } from "./restrict-agent-view";

/**
 * Section « Ce que X peut faire » de la fiche d'un agent (#69) : une ligne par capacité, dite en
 * toutes lettres (« Automatique », « Vous demande avant », « Jamais »), et un avertissement quand
 * l'assistant connecté est trop ancien pour refuser à la source. Les droits d'un agent restreint se
 * règlent depuis cette fiche (#203) ; un agent d'avant les permissions peut être restreint
 * (« Restreindre », #185). Le CEO n'a pas cette section.
 */
export function AgentPermissionsSection({
  agent,
  onDirtyChange,
}: {
  agent: Agent;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { restrictAgent, setAgentPermissions, offices } = useOrganisation();
  const restrictsAtSource = useAssistantRestrictsAtSource();
  // Les connecteurs réellement disponibles pour l'agent (#207) : tant que la liste n'est pas lue, aucune ligne.
  const { state } = useCompanyTools();
  const office = offices.find((candidate) => candidate.id === agent.officeId) ?? null;
  const { available: connectors, retainedIds } =
    state.status === "ready"
      ? connectorScopeOf(state.tools, office, agent)
      : { available: [], retainedIds: [] };
  return (
    <AgentPermissionsPanel
      agent={agent}
      restrictsAtSource={restrictsAtSource}
      restrict={(capabilities) => restrictAgent(agent.id, capabilities)}
      connectors={connectors}
      retainedConnectorIds={retainedIds}
      setPermissions={(change) =>
        setAgentPermissions(agent.id, change.levels, change.connectorLevels, change.skillLevels)
      }
      {...(onDirtyChange && { onDirtyChange })}
    />
  );
}

/** La section, sans dépendance au contexte : testée telle quelle dans un vrai navigateur. */
export function AgentPermissionsPanel({
  agent,
  restrictsAtSource,
  connectors = [],
  retainedConnectorIds = [],
  restrict,
  setPermissions,
  onDirtyChange,
}: {
  agent: Agent;
  restrictsAtSource: boolean;
  /** Outils de l'entreprise (#207) : une ligne de niveau par connecteur. */
  connectors?: readonly ToolRef[];
  /** Connecteurs de l'entreprise sans ligne pour cet agent (niveau conservé à l'enregistrement). */
  retainedConnectorIds?: readonly string[];
  restrict: (
    capabilities: readonly AgentCapability[],
  ) => Promise<Result<Agent, AgentChangeFailure>>;
  setPermissions: (change: PermissionChange) => Promise<Result<Agent, AgentChangeFailure>>;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const uid = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const [done, setDone] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // Un refus périmé (déjà restreint ailleurs, panne après coup) relit la liste : l'agent n'est plus
  // « non restreint », le panneau est démonté et le focus tomberait sur `body`. Il revient au titre.
  const unrestricted = isUnrestrictedAgent(agent);
  useEffect(() => {
    if (failure !== null && !unrestricted) title.current?.focus();
  }, [failure, unrestricted]);
  const view = agentPermissions(agent);
  if (view === null) return null;
  const outdated = !restrictsAtSource && agent.requestableTools !== undefined;
  return (
    <section aria-labelledby={`${uid}-title`} className="flex flex-col gap-3">
      <h3 id={`${uid}-title`} ref={title} tabIndex={-1} className="text-sm font-bold outline-none">
        Ce que {agent.name} peut faire
      </h3>
      {(view.rows.length > 0 ||
        connectors.some((tool) => tool.kind === "connector") ||
        Object.keys(agent.skillLevels ?? {}).length > 0) && (
        <AgentLevelsEditor
          agent={agent}
          connectors={connectors}
          retainedConnectorIds={retainedConnectorIds}
          setPermissions={setPermissions}
          {...(onDirtyChange && { onDirtyChange })}
        />
      )}
      {view.notice && (
        <p role="note" className="text-sm text-[#78350F]">
          {view.notice}
        </p>
      )}
      {unrestricted && (
        <RestrictAgentPanel
          agent={agent}
          restrict={restrict}
          onFailure={setFailure}
          onRestricted={() => {
            setFailure(null);
            setDone(restrictedMessage(agent.name));
            title.current?.focus();
          }}
        />
      )}
      {failure && (
        <p role="alert" className="text-sm font-medium text-red-700">
          <span>{failure}</span>
        </p>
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
