"use client";

import { useEffect, useId, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import { AgentGroupsPanel } from "./agent-groups-panel";
import { AgentSheet } from "./agent-sheet";
import { describeAgentFailure, dismissedMessage } from "./agent-sheet-view";
import { DismissConfirmation } from "./dismiss-confirmation";
import { routinesRemovedByDismissal } from "../domain/routine-removal";
import { removalNotice } from "./routine-removal-view";
import { useRoutines } from "./use-routines";
import { useOrganisation } from "./organisation-provider";
import type { TeamFocusRegistry } from "./team-focus";
import { TeamList } from "./team-list";
import { teamPanelId, TeamTabs, teamTabId, type TeamTab } from "./team-tabs";
import { reconcileFilter, type TeamFilter } from "./team-list-view";
import { INITIAL_TEAM_SCREEN, teamScreenReducer, vanishedAgentEvent } from "./team-screen";

const NO_FILTER: TeamFilter = { query: "", officeId: null };

/** L'agent qu'on s'apprête à renvoyer, figé à la demande : il disparaît de l'état dès le renvoi réussi. */
interface Dismissal {
  readonly agent: Agent;
  readonly officeName: string | null;
}

/**
 * Contenu de la fenêtre « Mon équipe » : les onglets « Agents » et « Groupes » (#414), la liste, la fiche d'un agent et la confirmation du renvoi. Le
 * panneau est monté seulement quand la fenêtre est ouverte (il repart donc de la liste).
 *
 * Focus rendu : à l'ouverture, le titre de la liste ; fiche refermée, la ligne de l'agent ; confirmation
 * ouverte, « Garder X » ; confirmation annulée, « Renvoyer X » ; après un renvoi ou si l'agent a
 * disparu, le titre de la liste (le message est dans une région vocale). `onHire` ouvre la Boutique.
 */
export function TeamPanel({
  initialAgent,
  onHire,
  onViewPost,
  onOpenOffices,
  onOpenTask,
  onPendingChange,
  onViewChange,
  closeAttempt,
  wrapSheet,
  questions,
}: {
  /** Ouvre directement la fiche de cet agent (clic sur son poste dans la scène). */
  initialAgent?: { id: Id; name: string };
  onHire: () => void;
  onViewPost: () => void;
  /** Ouvre « Mes bureaux » depuis la fiche d'un agent (réglage des outils du bureau). */
  onOpenOffices?: () => void;
  /** Ouvre une tâche dans la fenêtre « Tâches » (groupe impossible à supprimer). */
  onOpenTask?: (taskId: Id) => void;
  /** La fiche ouverte a (ou n'a plus) des modifications non enregistrées. */
  onPendingChange: (pending: boolean) => void;
  /**
   * Ce que le panneau affiche (liste, fiche ou confirmation d'un agent) et les agents connus : la
   * composition en déduit l'agent mis en évidence dans la scène, quelle que soit l'origine de l'ouverture.
   */
  onViewChange?: (
    view: { screen: "list" | "sheet" | "dismiss"; agentId: Id | null },
    agents: readonly { id: Id }[],
  ) => void;
  /** Tentatives de fermeture retenues par la garde de la coque. */
  closeAttempt: number;
  /** Questions en attente de l'équipe (#262), en tête de la liste. */
  questions?: ReactNode;
  /** Habille la fiche d'un agent (onglets « En direct » / « Fiche ») : branché par la composition. */
  wrapSheet?: (parts: {
    agent: Agent;
    sheet: ReactNode;
    hidden: boolean;
    onBack: () => void;
    /** Pour enregistrer le bouton retour que l'habillage affiche à la place de la fiche. */
    registry: TeamFocusRegistry;
    closeAttempt: number;
  }) => ReactNode;
}) {
  const { status, offices, agentsByOffice, groups, groupsStatus, dismissAgent } = useOrganisation();
  const uid = useId();
  const [tab, setTab] = useState<TeamTab>("agents");
  const [screen, dispatch] = useReducer(teamScreenReducer, initialAgent, (agent) =>
    agent
      ? teamScreenReducer(INITIAL_TEAM_SCREEN, {
          type: "open-agent",
          agentId: agent.id,
          agentName: agent.name,
        })
      : INITIAL_TEAM_SCREEN,
  );
  const [chosenFilter, setFilter] = useState<TeamFilter>(NO_FILTER);
  // Un bureau fermé entre-temps ne filtre plus rien (le champ revient à « Tous les bureaux »).
  const filter = reconcileFilter(chosenFilter, offices);
  const { state: routinesState, retry: reloadRoutines } = useRoutines();
  const [dismissal, setDismissal] = useState<Dismissal | null>(null);
  const [dismissFailure, setDismissFailure] = useState<string | null>(null);
  // Un renvoi est en vol : l'agent peut quitter l'état avant que le résultat ne soit traité.
  const [dismissing, setDismissing] = useState(false);

  const agents = useMemo(() => Object.values(agentsByOffice).flat(), [agentsByOffice]);
  const agent = agents.find((known) => known.id === screen.agentId);
  const viewScreen = screen.screen;
  const viewAgentId = screen.agentId;
  useEffect(() => {
    onViewChange?.({ screen: viewScreen, agentId: viewAgentId }, agents);
  }, [onViewChange, viewScreen, viewAgentId, agents]);
  // Panneau fermé : plus rien d'affiché.
  useEffect(() => () => onViewChange?.({ screen: "list", agentId: null }, []), [onViewChange]);

  // Éléments à qui rendre le focus (enregistrés par les écrans).
  const targets = useRef({
    listHeading: null as HTMLElement | null,
    rows: new Map<Id, HTMLElement>(),
    sheetHeading: null as HTMLElement | null,
    sheetBack: null as HTMLElement | null,
    dismissButton: null as HTMLElement | null,
    keepButton: null as HTMLElement | null,
  });
  const [registry] = useState<TeamFocusRegistry>(() => ({
    listHeading: (element) => {
      targets.current.listHeading = element;
    },
    row: (id, element) => {
      if (element) targets.current.rows.set(id, element);
      else targets.current.rows.delete(id);
    },
    sheetHeading: (element) => {
      targets.current.sheetHeading = element;
    },
    sheetBack: (element) => {
      targets.current.sheetBack = element;
    },
    dismissButton: (element) => {
      targets.current.dismissButton = element;
    },
    keepButton: (element) => {
      targets.current.keepButton = element;
    },
  }));

  const previous = useRef(screen);
  useEffect(() => {
    const before = previous.current;
    previous.current = screen;
    const found = targets.current;
    if (screen.screen === "list") {
      const row =
        before.screen === "sheet" && screen.agentId ? found.rows.get(screen.agentId) : null;
      (row ?? found.listHeading)?.focus();
    } else if (screen.screen === "sheet") {
      (before.screen === "dismiss" ? found.dismissButton : found.sheetBack)?.focus();
    } else {
      found.keepButton?.focus();
    }
  }, [screen]);

  // Un autre onglet a renvoyé l'agent dont la fiche est ouverte (la relecture l'a retiré de l'état) :
  // message et retour à la liste. Pas pendant notre propre renvoi.
  useEffect(() => {
    if (dismissing) return;
    const event = vanishedAgentEvent(screen, agents, status === "ready");
    if (event) dispatch(event);
  }, [screen, agents, status, dismissing]);

  const askDismiss = () => {
    if (!agent) return;
    const office = offices.find((known) => known.id === agent.officeId);
    setDismissal({ agent, officeName: office?.name ?? null });
    setDismissFailure(null);
    dispatch({ type: "ask-dismiss" });
  };

  const confirmDismiss = async () => {
    if (!dismissal || dismissing) return;
    setDismissing(true);
    setDismissFailure(null);
    const result = await dismissAgent(dismissal.agent.id);
    if (result.ok) {
      // Ses routines sont parties avec lui : la liste (et le compteur) sont relus.
      reloadRoutines();
      dispatch({
        type: "dismissed",
        message: dismissedMessage(dismissal.agent.name, dismissal.officeName),
      });
      setDismissal(null);
    } else {
      setDismissFailure(
        describeAgentFailure(result.error, "dismiss", dismissal.agent.name).message,
      );
    }
    setDismissing(false);
  };

  return (
    <>
      {screen.screen === "list" && (
        <>
          <TeamTabs
            uid={uid}
            tab={tab}
            labels={{
              agents: status === "ready" ? `Agents · ${agents.length}` : "Agents",
              groups:
                status === "ready" && groupsStatus === "ready"
                  ? `Groupes · ${groups.length}`
                  : "Groupes",
            }}
            onChange={setTab}
          />
          <div role="tabpanel" id={teamPanelId(uid, tab)} aria-labelledby={teamTabId(uid, tab)}>
            {tab === "agents" ? (
              <TeamList
                questions={questions}
                filter={filter}
                onFilterChange={setFilter}
                notice={screen.notice}
                onOpenAgent={(row) =>
                  dispatch({ type: "open-agent", agentId: row.id, agentName: row.name })
                }
                onHire={onHire}
                registry={registry}
              />
            ) : (
              <AgentGroupsPanel onOpenTask={onOpenTask} />
            )}
          </div>
        </>
      )}
      {screen.screen !== "list" &&
        agent &&
        (() => {
          const hidden = screen.screen === "dismiss";
          const sheet = (
            <AgentSheet
              key={agent.id}
              agent={agent}
              hidden={hidden}
              registry={registry}
              onBack={() => dispatch({ type: "back" })}
              onAskDismiss={askDismiss}
              onViewPost={onViewPost}
              onOpenOffices={onOpenOffices}
              onPendingChange={onPendingChange}
              closeAttempt={closeAttempt}
              embedded={wrapSheet !== undefined}
            />
          );
          return wrapSheet
            ? wrapSheet({
                agent,
                sheet,
                hidden,
                onBack: () => dispatch({ type: "back" }),
                registry,
                closeAttempt,
              })
            : sheet;
        })()}
      {screen.screen === "dismiss" && dismissal && (
        <DismissConfirmation
          agent={dismissal.agent}
          officeName={dismissal.officeName}
          pending={dismissing}
          failure={dismissFailure}
          notice={removalNotice(
            routinesRemovedByDismissal(
              routinesState.status === "ready" ? routinesState.routines : [],
              dismissal.agent.id,
            ),
          )}
          onConfirm={() => void confirmDismiss()}
          onCancel={() => dispatch({ type: "back" })}
          registry={registry}
        />
      )}
      {/* Région vocale toujours montée : le message d'un renvoi arrive avec le changement d'écran. */}
      <p role="status" className="sr-only">
        {screen.notice}
      </p>
    </>
  );
}
