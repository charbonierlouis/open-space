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
import { AdvancedConnectionSettings } from "@/features/bridge-connection/ui/advanced-connection-settings";
import { ConnectionGuide } from "@/features/bridge-connection/ui/connection-guide";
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
import { TeamPanel } from "@/features/organisation/ui/team-panel";
import { JOINED_TOAST_MS, joinedTeamMessage } from "@/features/organisation/ui/recruitment-view";
import type { Agent } from "@/features/organisation/domain/agent";
import type { ProjectCatalogue } from "@/features/organisation/application/project-catalogue";
import {
  BuildingIcon,
  ClipboardIcon,
  DeskIcon,
  FolderIcon,
  GearIcon,
  RepeatIcon,
  ToolsIcon,
  LinkIcon,
  ShopIcon,
  SunIcon,
  WorkflowIcon,
} from "@/shared/ui/icons";
import { ModalWindow } from "@/shared/ui/modal-window";
import { closesDrawerOnViewPost, drawerMode, sideLayout } from "@/shared/ui/drawer-layout";
import { SideDrawer } from "@/shared/ui/side-drawer";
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
import { CeoChatHost } from "./ceo-chat-host";
import { shouldPromptConnection } from "./first-launch";
import {
  acceptsBuiltRoom,
  announcementHost,
  closeBlockedReason,
  permissionsBlocked,
  guardPanelAction,
  type PanelAction,
  isDrawer,
  panelReducer,
  TEAM_DRAWER_ID,
  PANEL_VIEWS,
  SETTINGS_HELP,
  type OpenPanel,
  type PanelId,
} from "./open-panel";
import { toastAfterPanelChange, type JoinedToast } from "./joined-toast";
import { startAction, type StartAction } from "./start-action";
import { ShellHeader } from "./shell-header";
import { MyDayPanel } from "./my-day-panel";
import { UsageBanners } from "./usage-banners";

const PANEL_ICONS: Record<PanelId, { icon: ReactNode; className: string }> = {
  shop: { icon: <ShopIcon />, className: "bg-[#FEF3C7] text-[#B45309]" },
  offices: { icon: <DeskIcon />, className: "bg-[#E0E7FF] text-[#4338CA]" },
  build: { icon: <BuildingIcon />, className: "bg-[#E0E7FF] text-[#4338CA]" },
  connection: { icon: <LinkIcon />, className: "bg-[#CCFBF1] text-[#0F766E]" },
  settings: { icon: <GearIcon />, className: "bg-zinc-100 text-[#1C1B22]" },
  tasks: { icon: <ClipboardIcon />, className: "bg-[#CCFBF1] text-[#0F766E]" },
  workflows: { icon: <WorkflowIcon />, className: "bg-[#EDE9FE] text-[#6D28D9]" },
  routines: { icon: <RepeatIcon />, className: "bg-[#CCFBF1] text-[#0F766E]" },
  tools: { icon: <ToolsIcon />, className: "bg-[#EDE9FE] text-[#6D28D9]" },
  deliverables: { icon: <FolderIcon />, className: "bg-[#FEF3C7] text-[#B45309]" },
  day: { icon: <SunIcon />, className: "bg-[#FEF3C7] text-[#B45309]" },
};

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
  onHired,
  onClose,
  onOpenSettings,
  onOpenShop,
  onOpenTasks,
  routineId,
  onOpenRoutines,
  focusRequest,
  start,
  onStart,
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
  onHired: (agent: Agent, officeId: string) => void;
  onClose: () => void;
  onOpenSettings: () => void;
  onOpenShop: () => void;
  onOpenTasks: () => void;
  /** Routine à ouvrir d'emblée dans la fenêtre « Routines » (lien depuis la carte d'une tâche). */
  routineId: string | null;
  onOpenRoutines: (routineId: string | null) => void;
  /** Demande « Voir la tâche » : la carte visée de « Tâches » reçoit le focus (à chaque clic). */
  focusRequest: FocusRequest | null;
  start: StartAction;
  onStart: () => void;
}) {
  switch (panel) {
    case "shop":
      return <AgentShop onBuild={onBuild} onHired={onHired} />;
    case "offices":
      return (
        <OfficesWindow
          onBuild={onBuild}
          onGoTo={onGoTo}
          onBusyChange={onOfficeActionChange}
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
      return (
        <ConnectionGuide
          onLater={onClose}
          onStart={onStart}
          startLabel={start.label}
          onOpenSettings={onOpenSettings}
        />
      );
    case "tasks":
      return (
        <TasksWindow
          onOpenShop={onOpenShop}
          onOpenRoutines={onOpenRoutines}
          focusRequest={focusRequest}
        />
      );
    case "workflows":
      return <WorkflowsWindow />;
    case "routines":
      return <RoutinesWindow openRoutineId={routineId} onOpenTasks={onOpenTasks} />;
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
          <p className="text-sm text-[#5B5A66]">{SETTINGS_HELP}</p>
          <AdvancedConnectionSettings />
        </>
      );
  }
}

/**
 * Coque de la page : scène en plein écran, en-tête, barre d'actions, boutons de caméra et fenêtres.
 * Rien ne couvre la scène en dehors de ces barres. Une seule fenêtre est ouverte à la fois
 * (`panelReducer`) ; à la fermeture, le focus revient au bouton qui l'a ouverte.
 */
export function AppShell() {
  const organisation = useOrganisation();
  const { projectCatalogue, linked, claudeImport, toolLinks } = useLiveWork();
  const { showFloor, focusOffice, focusedOfficeId, hiring } = organisation;
  const start = startAction(organisation);
  const [commands] = useState(createCameraCommands);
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

  // Modifications non enregistrées de la fiche ouverte dans le tiroir, et tentatives de fermeture retenues.
  const [teamPending, setTeamPending] = useState(false);
  const [closeAttempt, setCloseAttempt] = useState(0);

  // Garde unique : toute action qui ferait quitter le tiroir passe ici ; avec des modifications en
  // attente, il reste ouvert et la fiche affiche l'avertissement (comme Échap).
  const request = (action: PanelAction) => {
    if (guardPanelAction(openPanel, action, teamPending) === "warn") {
      setCloseAttempt((count) => count + 1);
      return false;
    }
    dispatch(action);
    return true;
  };

  // Agent dont la fiche s'ouvre à l'ouverture du tiroir (clic sur son poste dans la scène) ; `nonce`
  // remonte le panneau quand le tiroir est déjà ouvert.
  const [teamAgent, setTeamAgent] = useState<TeamAgent | null>(null);
  // Agent que le panneau d'équipe affiche (ouvert depuis la scène ou la liste) : anneau dans la scène.
  const [shownAgent, setShownAgent] = useState<string | null>(null);
  const showAgent = useCallback(
    (view: Parameters<typeof shownAgentId>[0], agents: Parameters<typeof shownAgentId>[1]) =>
      setShownAgent(shownAgentId(view, agents)),
    [],
  );

  const open = (panel: PanelId | "team") => (event: MouseEvent<HTMLElement>) => {
    // Résumé « N agents » et bouton « Équipe » (aria-expanded) : un second clic referme le tiroir.
    const accepted = request({ type: panel === "team" ? "toggle" : "open", panel });
    // Retenue par la garde : l'agent ciblé (donc la clé du panneau) est gardé, la saisie n'est pas perdue.
    setTeamAgent((current) => afterOpenRequest(current, accepted));
    if (!accepted) return;
    setTrigger(event.currentTarget);
    setCreateAt(null);
  };

  // Clic sur l'indicateur d'écran partagé d'un poste : le panneau de l'agent s'ouvre sur sa vue en
  // direct. Des modifications non enregistrées de la fiche ouverte sont gardées (avertissement).
  const openAgentFromScene = (agentId: string) => {
    const agent = Object.values(organisation.agentsByOffice)
      .flat()
      .find((known) => known?.id === agentId);
    if (!agent) return;
    const decision = requestFromScene(teamAgent, agent, teamPending);
    if (decision.type === "warn") {
      setCloseAttempt((count) => count + 1);
      return;
    }
    if (!request({ type: "open", panel: "team" })) return;
    setTrigger(null);
    setCreateAt(null);
    setTeamAgent(decision.agent);
  };

  // Clic sur un emplacement libre de la scène (pas d'élément HTML déclencheur : le focus de retour
  // est le bouton Bureaux) : « Construire une pièce » s'ouvre avec cet emplacement présélectionné.
  const createOfficeAt = (slot: FloorSlot) => {
    if (!request({ type: "open", panel: "build" })) return;
    setTrigger(officesRef.current);
    setCreateAt(slot);
  };

  // « Nouveau bureau » (fenêtre Mes bureaux) : même fenêtre, sans emplacement imposé.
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

  // « Embaucher un agent » (tiroir Mon équipe) : la Boutique remplace le tiroir (un seul à la fois) ; à sa
  // fermeture le focus revient au bouton qui avait ouvert le tiroir.
  const hireFromTeam = () => {
    if (!request({ type: "open", panel: "shop" })) return;
    setCreateAt(null);
  };

  // « Régler les outils du bureau » (fiche d'un agent) : « Mes bureaux » remplace le tiroir.
  const openOfficesFromTeam = () => {
    if (!request({ type: "open", panel: "offices" })) return;
    setCreateAt(null);
  };

  // « Voir son poste » : la feuille modale cache la scène, elle se ferme (le focus revient au bouton
  // « Équipe ») ; le tiroir latéral reste ouvert à côté de la scène.
  const viewPost = () => {
    if (closesDrawerOnViewPost(drawerMode(viewportWidth))) request({ type: "close" });
  };

  // « Voir dans les tâches » / « Lui confier une tâche » (tiroir Mon équipe) : la fenêtre Tâches remplace
  // le tiroir ; à sa fermeture le focus revient au bouton qui avait ouvert le tiroir.
  const openTasksFromTeam = () => {
    if (!request({ type: "open", panel: "tasks" })) return;
    setCreateAt(null);
  };

  // « Voir la tâche » (carte acceptée de la discussion) : la fenêtre Tâches s'ouvre ; à sa fermeture le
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

  // Menu du compte : « Mes workflows » ; le focus revient au bouton du compte.
  const openWorkflowsFromAccount = () => {
    if (!request({ type: "open", panel: "workflows" })) return;
    setTrigger(accountRef.current);
    setCreateAt(null);
  };

  // Menu du compte : « Outils de l'entreprise » ; le focus revient au bouton du compte.
  const openToolsFromAccount = () => {
    if (!request({ type: "open", panel: "tools" })) return;
    setTrigger(accountRef.current);
    setCreateAt(null);
  };

  // Menu du compte : « Livrables » ; le focus revient au bouton du compte.
  const openDeliverablesFromAccount = () => {
    if (!request({ type: "open", panel: "deliverables" })) return;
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
    // Un déclencheur masqué (ex. bouton « Équipe » de la barre après un élargissement) ne peut pas
    // recevoir le focus.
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

  const drawerOpen = isDrawer(openPanel);
  const viewportWidth = useViewportWidth();
  // Tiroir latéral ouvert : barre d'actions, caméra et pilule se rangent à gauche du tiroir.
  const layout = drawerOpen ? sideLayout(viewportWidth) : null;
  const windowPanel = openPanel !== null && !isDrawer(openPanel) ? openPanel : null;
  const view = windowPanel ? PANEL_VIEWS[windowPanel] : null;
  const icon = windowPanel ? PANEL_ICONS[windowPanel] : null;
  const blockedReason = closeBlockedReason(openPanel, { hiring, building, officeAction });

  return (
    <>
      <SiteVersionBanner
        refusedByAssistant={bridge.rejection === "protocol_mismatch" && bridge.outdated === "app"}
      />
      <OfficeFloor
        cameraCommands={commands}
        onCreateAt={createOfficeAt}
        onSelectAgent={openAgentFromScene}
        selectedAgentId={sceneSelection(shownAgent, drawerOpen)}
      />
      <ShellHeader
        pillRef={pillRef}
        accountRef={accountRef}
        onOpenComputerSettings={openComputerSettings}
        onOpenWorkflows={openWorkflowsFromAccount}
        onOpenDeliverables={openDeliverablesFromAccount}
        onOpenTools={openToolsFromAccount}
        announceConnection={announcementHost(openPanel) === "header"}
        onOpenConnection={open("connection")}
        onOpenSettings={open("settings")}
        onOpenTeam={open("team")}
        onOpenDay={open("day")}
        teamOpen={drawerOpen}
      />
      <UsageBanners
        hidden={openPanel !== null && !drawerOpen}
        onOpenDetail={() => {
          if (request({ type: "open", panel: "day" })) {
            setTrigger(null);
            setCreateAt(null);
          }
        }}
      />
      {focusedOfficeId !== null && (
        <div
          style={layout ? { maxWidth: layout.pillMaxWidth } : undefined}
          className="pointer-events-none fixed top-[5.25rem] left-6 z-20 flex max-w-[calc(100vw-3rem)] max-sm:left-3 max-sm:max-w-[calc(100vw-1.5rem)]"
        >
          <div className="pointer-events-auto min-w-0">
            <FocusedOfficePill />
          </div>
        </div>
      )}
      <div
        style={layout ? { right: layout.cameraRight, bottom: layout.cameraBottom } : undefined}
        className="fixed right-6 bottom-40 z-20 max-sm:right-3 sm:bottom-6"
      >
        <CameraControls
          commands={commands}
          onFit={() => {
            showFloor();
            commands.fit();
          }}
        />
      </div>
      <ActionBar
        officesRef={officesRef}
        tasksRef={tasksRef}
        messagesRef={messagesRef}
        onOpenMessages={toggleChat}
        messagesOpen={chatOpen}
        unreadCount={ceoChat.state.unreadCount}
        onOpenShop={open("shop")}
        onOpenOffices={open("offices")}
        onOpenTasks={open("tasks")}
        onOpenWorkflows={open("workflows")}
        onOpenTeam={open("team")}
        teamOpen={drawerOpen}
        centerX={layout?.barCenterX}
      />
      <div className="pointer-events-none fixed inset-x-0 top-[9.5rem] z-30 flex justify-center px-3">
        <p
          role="status"
          className={
            joined
              ? "pointer-events-auto rounded-full bg-[#1C1B22] px-5 py-3 text-sm font-bold text-white shadow-[0_8px_24px_rgba(28,27,34,0.35)] motion-safe:animate-sheet-up"
              : "sr-only"
          }
        >
          {joined?.message}
        </p>
      </div>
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
          {...(layout && { rightOffset: layout.cameraRight })}
        />
      )}
      <WelcomeDialog />
      <CompanyTemplateDialog
        catalogue={projectCatalogue}
        linked={linked}
        claudeImport={claudeImport}
        link={toolLinks.link}
      />
      <PermissionsLayer
        blocked={permissionsBlocked(openPanel, drawerMode(viewportWidth))}
        tasksRef={tasksRef}
      />
      {drawerOpen && (
        <SideDrawer
          id={TEAM_DRAWER_ID}
          label="Mon équipe"
          onClose={() => request({ type: "close" })}
          liveRegion={<ConnectionAnnouncer />}
        >
          <TeamPanel
            key={teamAgent?.nonce ?? 0}
            {...(teamAgent ? { initialAgent: { id: teamAgent.id, name: teamAgent.name } } : {})}
            onHire={hireFromTeam}
            onViewPost={viewPost}
            onOpenOffices={openOfficesFromTeam}
            onPendingChange={setTeamPending}
            onViewChange={showAgent}
            closeAttempt={closeAttempt}
            wrapSheet={({ agent, sheet, hidden, onBack, registry, closeAttempt: attempt }) => (
              <AgentPanel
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
        </SideDrawer>
      )}
      {windowPanel && view && icon && (
        <ModalWindow
          key={windowPanel}
          title={view.title}
          subtitle={view.subtitle}
          icon={icon.icon}
          iconClassName={icon.className}
          onClose={() => {
            setCreateAt(null);
            dispatch({ type: "close" });
          }}
          closeBlockedReason={blockedReason}
          // Une seule région vocale, pour toutes les fenêtres (le statut visible du guide est du texte simple).
          liveRegion={<ConnectionAnnouncer />}
          wide={view.wide}
          board={windowPanel === "tasks"}
        >
          <PanelContent
            panel={windowPanel}
            createAt={createAt}
            projectCatalogue={projectCatalogue}
            linked={linked}
            onBuild={buildRoom}
            onBuilt={roomBuilt}
            onBuildingChange={setBuilding}
            onOfficeActionChange={setOfficeAction}
            onGoTo={goToOffice}
            onHired={agentHired}
            onClose={() => dispatch({ type: "close" })}
            onOpenSettings={() => dispatch({ type: "open", panel: "settings" })}
            onOpenShop={() => dispatch({ type: "open", panel: "shop" })}
            onOpenTasks={() => dispatch({ type: "open", panel: "tasks" })}
            routineId={routineId}
            focusRequest={chatFocus}
            onOpenRoutines={(id) => {
              setRoutineId(id);
              dispatch({ type: "open", panel: "routines" });
            }}
            start={start}
            onStart={() => dispatch(start.action)}
          />
        </ModalWindow>
      )}
    </>
  );
}
