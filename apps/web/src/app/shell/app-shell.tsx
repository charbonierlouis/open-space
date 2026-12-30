"use client";

import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { createConnectionPromptStore } from "@/features/bridge-connection/ui/connection-prompt";
import { useSharedBridgeConnection } from "@/features/bridge-connection/ui/bridge-connection-provider";
import { ConnectionAnnouncer } from "@/features/bridge-connection/ui/connection-pill";
import { ClaudeConnectedToast } from "@/features/bridge-connection/ui/claude-login-panel";
import { AdvancedConnectionSettings } from "@/features/bridge-connection/ui/advanced-connection-settings";
import { DesktopDownloadPanel } from "@/features/bridge-connection/ui/desktop-download-panel";
import type { DeviceKind } from "@/features/bridge-connection/domain/desktop-download";
import { useDeviceKind } from "@/features/bridge-connection/ui/use-device-kind";
import { AgentLimitHost } from "../agent-limit-host";
import { AmbianceSettingSection } from "@/features/settings/ui/ambiance-setting-section";
import { SiteVersionBanner } from "@/features/site-version/ui/site-version-banner";
import { createCameraCommands } from "@/features/office-scene/domain/camera-commands";
import { CameraControls } from "@/features/office-scene/ui/camera-controls";
import type { FloorSlot } from "@/features/organisation/domain/floor-slot";
import type { Office } from "@/features/organisation/domain/office";
import { FocusedOfficePill } from "@/features/organisation/ui/focused-office-pill";
import { BuildRoomForm } from "@/features/organisation/ui/build-room-form";
import { OfficesWindow } from "@/features/organisation/ui/offices-window";
import { useCompany } from "@/features/organisation/ui/company-provider";
import { WelcomeDialog } from "@/features/organisation/ui/welcome-dialog";
import { CompanyTemplateDialog } from "@/features/organisation/ui/company-template-dialog";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import { CompanyToolsHost } from "../company-tools-host";
import { WorkflowsWindow } from "@/features/organisation/ui/workflows-window";
import { RoutinesWindow } from "@/features/organisation/ui/routines-window";
import { DeliverableGallery } from "@/features/organisation/ui/deliverable-gallery";
import { AgentShop } from "@/features/organisation/ui/agent-shop";
import {
  afterOpenRequest,
  requestFromScene,
  sceneSelection,
  shownAgentId,
  type TeamAgent,
} from "./team-agent";
import { AgentPanel } from "../agent-panel";
import {
  PendingQuestions,
  PendingQuestionsButton,
} from "@/features/organisation/ui/pending-questions";
import { usePendingQuestions } from "@/features/organisation/ui/use-pending-questions";
import { TeamPanel } from "@/features/organisation/ui/team-panel";
import { JOINED_TOAST_MS, joinedTeamMessage } from "@/features/organisation/ui/recruitment-view";
import type { Agent } from "@/features/organisation/domain/agent";
import type { ProjectCatalogue } from "@/features/organisation/application/project-catalogue";
import { ModalWindow } from "@/shared/ui/modal-window";
import { NoticeCard } from "@/shared/ui/notice-card";
import { useViewportWidth } from "@/shared/ui/use-viewport-width";
import { useCeoChat } from "../ceo-chat-provider";
import { useLiveWork } from "../live-work-provider";
import { OfficeFloor } from "../office-floor";
import { PermissionsLayer } from "../permissions/permissions-layer";
import {
  focusRequest as newFocusRequest,
  type FocusRequest,
} from "@/features/organisation/ui/task-board-focus";
import { TasksWindow } from "../tasks-window";
import { ActionBar } from "./action-bar";
import { BottomStack } from "./bottom-stack";
import { countAgents } from "./header-summary";
import { activeTab, type NavTabId } from "./nav-tabs";
import { SystemControls } from "./system-controls";
import { CeoChatHost } from "./ceo-chat-host";
import { shouldPromptConnection } from "./first-launch";
import {
  acceptsBuiltRoom,
  announcementHost,
  closeBlockedReason,
  guardPanelAction,
  holdsPendingDraft,
  type PanelAction,
  panelReducer,
  PANEL_VIEWS,
  connectionSubtitle,
  announcesConnection,
  permissionsPlacement,
  SETTINGS_HELP,
  type OpenPanel,
  type PanelId,
} from "./open-panel";
import { toastAfterPanelChange, type JoinedToast } from "./joined-toast";
import { ShellHeader } from "./shell-header";
import { MyDayPanel } from "./my-day-panel";
import { UsageBanners } from "./usage-banners";

/** À partir de cette largeur, la barre du bas tient sur une rangée et porte compte et réglages. */
const WIDE_BAR_MIN_WIDTH = 1024;

function PanelContent({
  panel,
  createAt,
  projectCatalogue,
  linked,
  onBuild,
  onBuilt,
  onBuildingChange,
  onOfficeActionChange,
  onGoTo,
  onOfficeHeadingChange,
  onOfficeDirtyChange,
  closeAttempt,
  onHired,
  device,
  onClose,
  onOpenShop,
  onOpenTasks,
  onOpenTask,
  onOpenWorkflows,
  routineId,
  onOpenRoutines,
  onAnswerQuestion,
  focusRequest,
  team,
}: {
  panel: PanelId;
  createAt: FloorSlot | null;
  projectCatalogue: ProjectCatalogue;
  linked: boolean;
  onBuild: () => void;
  onBuilt: (office: Office) => void;
  onBuildingChange: (building: boolean) => void;
  onOfficeActionChange: (busy: boolean) => void;
  onGoTo: () => void;
  /** Vue « Consignes » de « Mes bureaux » : titre de fenêtre et saisie non enregistrée. */
  onOfficeHeadingChange: (heading: { title: string; subtitle: string } | null) => void;
  onOfficeDirtyChange: (dirty: boolean) => void;
  closeAttempt: number;
  onHired: (agent: Agent, officeId: string) => void;
  onClose: () => void;
  onOpenShop: () => void;
  onOpenTasks: () => void;
  /** « Voir la tâche » : le tableau s'ouvre et la carte reçoit le focus. */
  onOpenTask: (taskId: string) => void;
  onOpenWorkflows: () => void;
  /** Routine à ouvrir d'emblée dans la fenêtre « Routines » (lien depuis la carte d'une tâche). */
  routineId: string | null;
  onOpenRoutines: (routineId: string | null) => void;
  /** « Répondre » sur une carte : panneau de l'agent qui pose la question. */
  onAnswerQuestion: (agentId: string) => void;
  /** Demande « Voir la tâche » : la carte visée de « Tâches » reçoit le focus (à chaque clic). */
  focusRequest: FocusRequest | null;
  /** « Mon équipe » : monté ici, son état vit dans la coque. */
  team: ReactNode;
  /** Mobile ou ordinateur : la fenêtre de liaison en dépend (#252). */
  device: DeviceKind;
}) {
  switch (panel) {
    case "team":
      return team;
    case "shop":
      return <AgentShop onBuild={onBuild} onHired={onHired} />;
    case "offices":
      return (
        <OfficesWindow
          onBuild={onBuild}
          onGoTo={onGoTo}
          onBusyChange={onOfficeActionChange}
          onHeadingChange={onOfficeHeadingChange}
          onDirtyChange={onOfficeDirtyChange}
          closeAttempt={closeAttempt}
          projectCatalogue={projectCatalogue}
          linked={linked}
        />
      );
    case "build":
      return (
        <BuildRoomForm
          initialSlot={createAt}
          projectCatalogue={projectCatalogue}
          linked={linked}
          onBuilt={onBuilt}
          onBusyChange={onBuildingChange}
        />
      );
    case "connection":
      return <DesktopDownloadPanel device={device} onLater={onClose} />;
    case "tasks":
      return (
        <TasksWindow
          onOpenShop={onOpenShop}
          onOpenRoutines={onOpenRoutines}
          onAnswerQuestion={onAnswerQuestion}
          focusRequest={focusRequest}
        />
      );
    case "workflows":
      return <WorkflowsWindow />;
    case "routines":
      return (
        <RoutinesWindow
          openRoutineId={routineId}
          onOpenTasks={onOpenTasks}
          onOpenTask={onOpenTask}
          onOpenWorkflows={onOpenWorkflows}
        />
      );
    case "tools":
      return <CompanyToolsHost />;
    case "deliverables":
      // « Ouvrir la tâche » : la fenêtre Tâches remplace la galerie (et son aperçu).
      return <DeliverableGallery onOpenTask={onOpenTasks} />;
    case "day":
      return <MyDayPanel />;
    case "settings":
      return (
        <>
          <AmbianceSettingSection />
          <AgentLimitHost />
          <p className="mt-6 text-sm text-muted">{SETTINGS_HELP}</p>
          <AdvancedConnectionSettings />
        </>
      );
  }
}

/**
 * Coque de la page : scène en plein écran, en-tête, barre d'onglets, boutons de caméra et fenêtres.
 * Rien ne couvre la scène en dehors de ces barres. Une seule fenêtre est ouverte à la fois
 * (`panelReducer`) ; à la fermeture, le focus revient au bouton qui l'a ouverte.
 */
export function AppShell() {
  const organisation = useOrganisation();
  const { projectCatalogue, linked, claudeImport } = useLiveWork();
  const { showFloor, focusOffice, focusedOfficeId, hiring } = organisation;
  // Questions en attente (#262) : compteur dans l'en-tête, liste dans « Mon équipe ».
  const questions = usePendingQuestions();
  const [questionsOpen, setQuestionsOpen] = useState(false);
  const [commands] = useState(createCameraCommands);
  const device = useDeviceKind();
  const [openPanel, dispatch] = useReducer(panelReducer, null as OpenPanel);
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  // Emplacement choisi par « Nouvelle pièce ici » : présélectionné dans la fenêtre Bureaux.
  const [createAt, setCreateAt] = useState<FloorSlot | null>(null);
  // Routine à ouvrir d'emblée dans « Routines » : le lien de la carte d'une tâche (#122).
  const [routineId, setRoutineId] = useState<string | null>(null);
  // Tâche visée par « Voir la tâche » (discussion avec le CEO) : sa carte reçoit le focus dans « Tâches ».
  const [chatFocus, setChatFocus] = useState<FocusRequest | null>(null);
  if (openPanel !== "tasks" && chatFocus !== null) setChatFocus(null);
  // Une pièce se construit : la fenêtre « Construire une pièce » ne se ferme pas avant le résultat.
  const [building, setBuilding] = useState(false);
  // Une carte de « Mes bureaux » enregistre une action : la fenêtre ne se ferme pas avant le résultat.
  const [officeAction, setOfficeAction] = useState(false);
  // Fenêtre ouverte « maintenant » : le résultat d'une construction arrive après un `await`, dans une
  // fermeture qui a pu être créée avant un changement de fenêtre.
  const openPanelRef = useRef<OpenPanel>(null);
  // Bulle « X a rejoint l'équipe » : disparaît seule, sans toucher aux autres annonces.
  // L'embauche est faite : le message n'est écrit qu'une fois la fenêtre fermée (une fenêtre modale
  // couvre le reste de la page : un message écrit avant ne serait pas annoncé).
  const [arrived, updateArrived] = useReducer(toastAfterPanelChange, null as JoinedToast | null);
  const { ready, pairing, state: bridge } = useSharedBridgeConnection();
  // Première connexion : la fenêtre « Votre entreprise est prête » passe avant la proposition de lien.
  const { state: company } = useCompany();
  const welcomePending = company.status === "ready" && company.welcome !== null;
  const pillRef = useRef<HTMLButtonElement>(null);
  const accountRef = useRef<HTMLButtonElement>(null);
  const officesRef = useRef<HTMLButtonElement>(null);
  const tasksRef = useRef<HTMLButtonElement>(null);
  const messagesRef = useRef<HTMLButtonElement>(null);

  // Discussion avec le CEO (#126) : fenêtre non modale, ancrée près de la barre ; elle ne compte pas parmi
  // les fenêtres (`openPanel`) : la scène et la barre restent utilisables, et le focus lui est rendu
  // à sa fermeture sur le bouton « Messages ».
  const ceoChat = useCeoChat();
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMinimized, setChatMinimized] = useState(false);
  const toggleChat = () => {
    if (chatOpen) {
      setChatOpen(false);
      ceoChat.close();
      return;
    }
    setChatMinimized(false);
    setChatOpen(true);
    ceoChat.open();
  };
  const closeChat = () => {
    setChatOpen(false);
    ceoChat.close();
  };

  // Modifications non enregistrées de la fiche ouverte dans « Mon équipe », et tentatives de fermeture retenues.
  const [teamPending, setTeamPending] = useState(false);
  const [closeAttempt, setCloseAttempt] = useState(0);
  // « Mes bureaux » : la vue « Consignes » change le titre et peut avoir une saisie en attente.
  const [officeHeading, setOfficeHeading] = useState<{ title: string; subtitle: string } | null>(
    null,
  );
  const [officeDraft, setOfficeDraft] = useState(false);
  // Emplacement des demandes d'autorisation dans la fenêtre « Mon équipe ».
  const [permissionHost, setPermissionHost] = useState<HTMLDivElement | null>(null);

  // Garde unique : toute action qui ferait quitter « Mon équipe » passe ici ; avec des modifications en
  // attente, la fenêtre reste ouverte et la fiche affiche l'avertissement (comme Échap).
  const request = (action: PanelAction) => {
    const pending = holdsPendingDraft(openPanel, { team: teamPending, offices: officeDraft });
    if (guardPanelAction(openPanel, action, pending) === "warn") {
      setCloseAttempt((count) => count + 1);
      return false;
    }
    dispatch(action);
    return true;
  };

  // Agent dont la fiche s'ouvre avec « Mon équipe » (clic sur son poste dans la scène) ; `nonce`
  // remonte le panneau quand la fenêtre est déjà ouverte.
  const [teamAgent, setTeamAgent] = useState<TeamAgent | null>(null);
  // Agent que le panneau d'équipe affiche (ouvert depuis la scène ou la liste) : anneau dans la scène.
  const [shownAgent, setShownAgent] = useState<string | null>(null);
  const showAgent = useCallback(
    (view: Parameters<typeof shownAgentId>[0], agents: Parameters<typeof shownAgentId>[1]) =>
      setShownAgent(shownAgentId(view, agents)),
    [],
  );

  const open = (panel: PanelId) => (event: MouseEvent<HTMLElement>) => {
    const accepted = request({ type: "open", panel });
    // Retenue par la garde : l'agent ciblé (donc la clé du panneau) est gardé, la saisie n'est pas perdue.
    setTeamAgent((current) => afterOpenRequest(current, accepted));
    if (!accepted) return;
    setTrigger(event.currentTarget);
    setCreateAt(null);
  };

  // Clic sur l'indicateur d'écran partagé d'un poste : le panneau de l'agent s'ouvre sur sa vue en
  // direct. Des modifications non enregistrées de la fiche ouverte sont gardées (avertissement).
  const openAgentFromScene = (agentId: string) => {
    if (openAgent(agentId)) setTrigger(null);
  };

  /** Ouvre « Mon équipe » sur le panneau de cet agent ; `false` : inconnu, ou retenu par la garde. */
  const openAgent = (agentId: string): boolean => {
    const agent = Object.values(organisation.agentsByOffice)
      .flat()
      .find((known) => known?.id === agentId);
    if (!agent) return false;
    const decision = requestFromScene(teamAgent, agent, teamPending);
    if (decision.type === "warn") {
      setCloseAttempt((count) => count + 1);
      return false;
    }
    if (!request({ type: "open", panel: "team" })) return false;
    setCreateAt(null);
    setTeamAgent(decision.agent);
    return true;
  };

  // Clic sur un emplacement libre de la scène (pas d'élément HTML déclencheur : le focus de retour
  // est le bouton Bureaux) : « Construire une pièce » s'ouvre avec cet emplacement présélectionné.
  const createOfficeAt = (slot: FloorSlot) => {
    if (!request({ type: "open", panel: "build" })) return;
    setTrigger(officesRef.current);
    setCreateAt(slot);
  };

  // « Ouvrir un bureau » (fenêtre Mes bureaux) : même fenêtre, sans emplacement imposé.
  const buildRoom = () => {
    setCreateAt(null);
    dispatch({ type: "open", panel: "build" });
  };

  // Pièce construite : la fenêtre se ferme et la caméra se pose sur la nouvelle pièce.
  const roomBuilt = (office: Office) => {
    if (!acceptsBuiltRoom(openPanelRef.current)) return;
    setCreateAt(null);
    dispatch({ type: "close" });
    focusOffice(office.id);
  };

  // Agent embauché : la fenêtre se ferme, la caméra se pose sur la pièce et une bulle annonce son arrivée
  // (le nom final, éventuellement suffixé, vient du serveur).
  const agentHired = (agent: Agent, officeId: string) => {
    setCreateAt(null);
    dispatch({ type: "close" });
    focusOffice(officeId);
    updateArrived({
      type: "hired",
      toast: { id: agent.id, message: joinedTeamMessage(agent.name) },
    });
  };

  // « Embaucher un agent » (Mon équipe) : la Boutique remplace la fenêtre ; à sa fermeture le focus
  // revient au bouton qui avait ouvert « Mon équipe ».
  const hireFromTeam = () => {
    if (!request({ type: "open", panel: "shop" })) return;
    setCreateAt(null);
  };

  // « Régler les outils du bureau » (fiche d'un agent) : « Mes bureaux » remplace « Mon équipe ».
  const openOfficesFromTeam = () => {
    if (!request({ type: "open", panel: "offices" })) return;
    setCreateAt(null);
  };

  // « Voir son poste » : la fenêtre cache la scène, elle se ferme (le focus revient à « Équipe »).
  const viewPost = () => {
    request({ type: "close" });
  };

  // « Voir dans les tâches » / « Lui confier une tâche » : la fenêtre Tâches remplace « Mon équipe ».
  const openTasksFromTeam = () => {
    if (!request({ type: "open", panel: "tasks" })) return;
    setCreateAt(null);
  };

  // « Voir la tâche » (carte acceptée de la discussion, historique d'une routine) : la fenêtre Tâches s'ouvre ; à sa fermeture le
  // focus revient au bouton « Tâches ».
  const openTasksFromChat = (taskId: string) => {
    if (!request({ type: "open", panel: "tasks" })) return;
    setTrigger(tasksRef.current);
    setCreateAt(null);
    setChatFocus(newFocusRequest(taskId));
  };

  // Menu du compte : « Ordinateur relié sur cet appareil : réglages » ; le focus revient au bouton du compte.
  const openComputerSettings = () => {
    if (!request({ type: "open", panel: "settings" })) return;
    setTrigger(accountRef.current);
    setCreateAt(null);
  };

  // « Y aller » : le bureau est ciblé, la fenêtre se ferme pour laisser voir la scène.
  const goToOffice = () => {
    dispatch({ type: "close" });
  };

  // Premier lancement sans token : la fenêtre de connexion s'ouvre une fois par session d'onglet ;
  // le focus lui est rendu à la fermeture sur la pastille (son déclencheur de repli).
  useEffect(() => {
    const store = createConnectionPromptStore();
    if (
      !shouldPromptConnection({
        ready: ready && !welcomePending,
        hasToken: pairing.token !== "",
        alreadyPrompted: store.wasPrompted(),
      })
    ) {
      return;
    }
    store.markPrompted();
    setTrigger(pillRef.current);
    dispatch({ type: "open", panel: "connection" });
  }, [ready, pairing.token, welcomePending]);

  // Après la fermeture (fenêtre démontée), le focus retourne au déclencheur ; s'il a disparu du
  // document, à un repli (bouton Bureaux, sinon la page).
  useEffect(() => {
    if (openPanel !== null || trigger === null) return;
    // Repli : le bouton Bureaux, qui existe à toutes les largeurs.
    // Un déclencheur masqué ou remonté (changement de largeur) ne peut pas recevoir le focus.
    const usable = trigger.isConnected && (trigger.checkVisibility?.() ?? true);
    const target = usable ? trigger : officesRef.current;
    target?.focus();
  }, [openPanel, trigger]);

  // La bulle disparaît seule 5 s après la fermeture de la fenêtre (le message de deux arrivées de
  // suite est le même objet seulement s'il s'agit du même agent : l'identifiant relance le délai).
  const joined = openPanel === null ? arrived : null;
  useEffect(() => {
    if (joined === null) return;
    const timer = setTimeout(() => updateArrived({ type: "expired" }), JOINED_TOAST_MS);
    return () => clearTimeout(timer);
  }, [joined]);

  useEffect(() => {
    openPanelRef.current = openPanel;
    // La bulle est consommée une fois : une autre fenêtre qui s'ouvre l'efface (sinon elle reviendrait
    // à la fermeture de cette fenêtre).
    if (openPanel !== null) updateArrived({ type: "panel-opened" });
  }, [openPanel]);

  const viewportWidth = useViewportWidth();
  const wideBar = viewportWidth >= WIDE_BAR_MIN_WIDTH;
  const view = openPanel ? PANEL_VIEWS[openPanel] : null;
  const heading = openPanel === "offices" && officeHeading ? officeHeading : view;
  const blockedReason = closeBlockedReason(openPanel, { hiring, building, officeAction });
  const active = activeTab(openPanel, chatOpen);
  const agentCount = countAgents(organisation.agentsByOffice);
  const openTab = (tab: Exclude<NavTabId, "messages">) => open(tab);
  const systemControls = (
    <SystemControls
      variant={wideBar ? "bar" : "header"}
      active={active}
      pillRef={pillRef}
      accountRef={accountRef}
      announceConnection={announcementHost(openPanel) === "header"}
      onOpenConnection={open("connection")}
      onOpenSettings={open("settings")}
      onOpenComputerSettings={openComputerSettings}
    />
  );

  return (
    <>
      <OfficeFloor
        cameraCommands={commands}
        onCreateAt={createOfficeAt}
        onSelectAgent={openAgentFromScene}
        selectedAgentId={sceneSelection(shownAgent, openPanel === "team")}
      />
      <ShellHeader
        onOpenDay={open("day")}
        questions={
          <PendingQuestionsButton
            state={questions.state}
            onOpen={(event) => {
              setQuestionsOpen(true);
              open("team")(event);
            }}
          />
        }
        system={wideBar ? null : systemControls}
      />
      {focusedOfficeId !== null && (
        <div className="pointer-events-none fixed top-[7.5rem] left-3 z-20 flex max-w-[calc(100vw-1.5rem)] lg:top-[5.25rem] lg:left-6">
          <div className="pointer-events-auto min-w-0">
            <FocusedOfficePill />
          </div>
        </div>
      )}
      <BottomStack
        chatOpen={chatOpen}
        notices={
          <>
            <SiteVersionBanner
              refusedByAssistant={
                bridge.rejection === "protocol_mismatch" && bridge.outdated === "app"
              }
            />
            <UsageBanners
              hidden={openPanel !== null}
              onOpenDetail={() => {
                if (request({ type: "open", panel: "day" })) {
                  setTrigger(null);
                  setCreateAt(null);
                }
              }}
            />
            <div role="status" className={joined ? undefined : "sr-only"}>
              {joined && <NoticeCard tone="success" message={joined.message} />}
            </div>
          </>
        }
        camera={
          <CameraControls
            commands={commands}
            onFit={() => {
              showFloor();
              commands.fit();
            }}
          />
        }
      />
      <ActionBar
        active={active}
        onOpen={openTab}
        officesRef={officesRef}
        tasksRef={tasksRef}
        messagesRef={messagesRef}
        onOpenMessages={toggleChat}
        messagesOpen={chatOpen}
        unreadCount={ceoChat.state.unreadCount}
        agentCount={agentCount}
        system={wideBar ? systemControls : null}
      />
      <ClaudeConnectedToast />
      {chatOpen && (
        <CeoChatHost
          minimized={chatMinimized}
          onToggleMinimized={() => {
            setChatMinimized(!chatMinimized);
            ceoChat.setMinimized(!chatMinimized);
          }}
          onClose={closeChat}
          onOpenTask={openTasksFromChat}
          returnFocus={() => messagesRef.current}
        />
      )}
      <WelcomeDialog />
      <CompanyTemplateDialog
        catalogue={projectCatalogue}
        linked={linked}
        claudeImport={claudeImport}
      />
      <PermissionsLayer
        blocked={permissionsPlacement(openPanel) === "hidden"}
        host={permissionsPlacement(openPanel) === "window" ? permissionHost : null}
        tasksRef={tasksRef}
      />
      {openPanel && view && heading && (
        <ModalWindow
          key={openPanel}
          title={heading.title}
          subtitle={openPanel === "connection" ? connectionSubtitle(device) : heading.subtitle}
          onClose={() => {
            // « Mon équipe » peut retenir la fermeture (modifications non enregistrées).
            if (!request({ type: "close" })) return false;
            setCreateAt(null);
          }}
          closeBlockedReason={blockedReason}
          // Une seule région vocale, pour toutes les fenêtres (la liaison annonce elle-même son résultat).
          liveRegion={announcesConnection(openPanel) && <ConnectionAnnouncer />}
          // Les demandes d'autorisation s'affichent dans la fenêtre : la page, derrière, est inerte.
          banner={
            permissionsPlacement(openPanel) === "window" && (
              <div ref={setPermissionHost} tabIndex={-1} className="shrink-0" />
            )
          }
          wide={view.wide}
          board={openPanel === "tasks"}
        >
          <PanelContent
            panel={openPanel}
            createAt={createAt}
            projectCatalogue={projectCatalogue}
            linked={linked}
            device={device}
            onBuild={buildRoom}
            onBuilt={roomBuilt}
            onBuildingChange={setBuilding}
            onOfficeActionChange={setOfficeAction}
            onGoTo={goToOffice}
            onOfficeHeadingChange={setOfficeHeading}
            onOfficeDirtyChange={setOfficeDraft}
            closeAttempt={closeAttempt}
            onHired={agentHired}
            onClose={() => dispatch({ type: "close" })}
            onOpenShop={() => dispatch({ type: "open", panel: "shop" })}
            onOpenTasks={() => dispatch({ type: "open", panel: "tasks" })}
            onOpenTask={openTasksFromChat}
            onOpenWorkflows={() => dispatch({ type: "open", panel: "workflows" })}
            routineId={routineId}
            focusRequest={chatFocus}
            onAnswerQuestion={openAgent}
            onOpenRoutines={(id) => {
              setRoutineId(id);
              dispatch({ type: "open", panel: "routines" });
            }}
            team={
              <div className="-mx-6 max-sm:-mx-5">
                <div className="mx-auto w-full max-w-3xl">
                  <TeamPanel
                    key={teamAgent?.nonce ?? 0}
                    {...(teamAgent
                      ? { initialAgent: { id: teamAgent.id, name: teamAgent.name } }
                      : {})}
                    questions={
                      <PendingQuestions
                        state={questions.state}
                        open={questionsOpen}
                        onToggle={() => setQuestionsOpen(!questionsOpen)}
                        onSelect={(item) => openAgent(item.agentId)}
                        onRetry={questions.retry}
                      />
                    }
                    onHire={hireFromTeam}
                    onViewPost={viewPost}
                    onOpenOffices={openOfficesFromTeam}
                    onOpenTask={openTasksFromChat}
                    onPendingChange={setTeamPending}
                    onViewChange={showAgent}
                    closeAttempt={closeAttempt}
                    wrapSheet={({
                      agent,
                      sheet,
                      hidden,
                      onBack,
                      registry,
                      closeAttempt: attempt,
                    }) => (
                      <AgentPanel
                        onOpenChat={closeChat}
                        chatDismissed={chatOpen}
                        agent={agent}
                        sheet={sheet}
                        hidden={hidden}
                        onBack={onBack}
                        registry={registry}
                        closeAttempt={attempt}
                        onOpenTasks={openTasksFromTeam}
                      />
                    )}
                  />
                </div>
              </div>
            }
          />
        </ModalWindow>
      )}
    </>
  );
}
