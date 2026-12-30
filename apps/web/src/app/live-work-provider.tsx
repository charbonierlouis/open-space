"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { SKILL_LEVELS_PROTOCOL_VERSION } from "@open-space/shared/domain";
import { mcpServerOfTool, type ClaudeConnector, type Id } from "@open-space/shared/domain";
import type { ClaudeConnectorsBridge } from "@/features/organisation/application/claude-connectors-bridge";
import { autoAllowedServers } from "@/features/organisation/domain/connector-trust";
import { useClaudeConnectorList } from "./use-claude-connector-list";
import type { BrowserBoard } from "@/features/agent-sessions/domain/browser-session";
import type { JournalBoard } from "@/features/agent-sessions/domain/activity-journal";
import type { AttemptBoard } from "@/features/agent-sessions/domain/task-attempts";
import type { PauseBoard } from "@/features/agent-sessions/domain/task-pause";
import type { LiveBoard } from "@/features/agent-sessions/domain/live-activity";
import type {
  BrowserFrame,
  PermissionRequest,
} from "@/features/agent-sessions/domain/session-events";
import type { TaskMessageInput } from "@/features/agent-sessions/application/send-task-message";
import { composeLiveSessions } from "@/features/agent-sessions/ui/compose-live-sessions";
import { useLiveSessions } from "@/features/agent-sessions/ui/use-live-sessions";
import type { ClaudeUsageState } from "@/features/claude-usage/application/claude-usage-store";
import { composeClaudeUsage } from "@/features/claude-usage/ui/compose-claude-usage";
import { useClaudeUsage } from "@/features/claude-usage/ui/use-claude-usage";
import { useSharedBridgeConnection } from "@/features/bridge-connection/ui/bridge-connection-provider";
import {
  useOrganisation,
  useOrganisationSession,
} from "@/features/organisation/ui/organisation-provider";
import { isToolForbiddenForAgent } from "@/features/organisation/domain/tool-policy";
import { AssistantVersionProvider } from "@/features/organisation/ui/assistant-restriction-context";
import type { ProjectCatalogue } from "@/features/organisation/application/project-catalogue";
import { composeProjectCatalogue } from "@/features/organisation/ui/compose-project-catalogue";
import type { ToolRef } from "@/features/organisation/domain/tool";
import { composeModelAvailability } from "@/features/organisation/ui/compose-model-availability";
import {
  ModelAvailabilityProvider,
  type ModelAvailabilityContextValue,
} from "@/features/organisation/ui/model-availability-context";
import { useModelAvailabilityState } from "@/features/organisation/ui/use-model-availability-state";
import { composeDeliverableAccess } from "@/features/organisation/ui/compose-deliverables";
import {
  DeliverableAccessProvider,
  type DeliverableAccessValue,
} from "@/features/organisation/ui/deliverable-access-context";
import { composeToolLink } from "@/features/organisation/ui/compose-tool-link";
import { composeClaudeConnectors } from "@/features/organisation/ui/compose-claude-connectors";
import type { ClaudeConnectorsAccess } from "@/features/organisation/ui/claude-connectors-access";
import { composeToolDiscovery } from "@/features/organisation/ui/compose-tool-discovery";
import type {
  ClaudeDesktopImportAccess,
  ClaudeImportAccess,
} from "@/features/organisation/ui/claude-import-access";
import {
  isClaudeConnectorsAvailable,
  isClaudeDesktopImportAvailable,
  supportsConnectorTrust,
  isToolDiscoveryAvailable,
  isCommandAllowedAt,
  taskMessageAvailability,
} from "@/features/bridge-connection/domain/command-policy";
import type { ToolLinkState } from "@/features/organisation/ui/tool-link-state";
import { useToolLinks } from "@/features/organisation/ui/use-tool-links";
import { composeTaskExecution } from "@/features/organisation/ui/compose-task-execution";
import type {
  CeoDelegation,
  CeoDelegationState,
} from "@/features/organisation/application/ceo-delegation";
import { composeCeoDelegation } from "@/features/organisation/ui/compose-ceo-delegation";
import { useCeoDelegation } from "@/features/organisation/ui/use-ceo-delegation";
import { CeoAutoAssignSetting } from "@/features/organisation/application/ceo-auto-assign-setting";
import { useCompany } from "@/features/organisation/ui/company-provider";

/**
 * Le travail en direct, pour les écrans (#8 tâches, #9 permissions, #10 activité, #11 scène) :
 *  - `activities` : ce que fait chaque agent en ce moment (par `agentId`) ;
 *  - `journals` : journal borné de chaque agent (conservé à la déconnexion) ;
 *  - `permissions` : demandes d'autorisation en attente, dans l'ordre d'arrivée ;
 *  - `answerPermission` / `interrupt` : renvoient `false` si l'ordinateur n'est pas relié ;
 *  - `projectCatalogue` : les projets de l'ordinateur (formulaire « Construire une pièce ») ;
 *  - `toolLinks` : la liaison des outils à l'ordinateur (#117) : états connus, demande de liaison
 *    (jamais un accord : il se donne sur l'ordinateur) et vérification d'état ;
 *  - `claudeImport` : « Importer depuis mon Claude » (#148) : disponible seulement si l'ordinateur est
 *    relié et que la version négociée du protocole connaît la découverte (v16) ;
 *  - `computerCapacity` : nombre d'agents que l'ordinateur relié accepte (#412), `null` si inconnu ;
 *  - `requestDispatch()` : à appeler après un changement local des tâches (création, affectation…) ;
 *  - `ceo` : la répartition par le CEO (#88) : décisions en cours (par tâche) et leurs actions ;
 *  - `usage` : l'utilisation de Claude (#15) : jauge, alerte à 80 %, pause à 100 % (la répartition des
 *    tâches s'arrête tant que la pause dure et reprend seule à la remise à zéro) ;
 *  - `linked` : l'ordinateur est relié (sinon les tâches en cours sont à signaler « ordinateur
 *    déconnecté », voir `tasksOnDisconnectedComputer`).
 */
export interface LiveWork {
  readonly linked: boolean;
  readonly activities: LiveBoard;
  readonly journals: JournalBoard;
  /** Tentative en cours de chaque tâche : un message à un agent la vise (#421). */
  readonly attempts: AttemptBoard;
  /** Pause de chaque tâche, d'après l'ordinateur (#423). */
  readonly pauses: PauseBoard;
  /** Navigateur piloté de chaque agent (#121) : image, journal des actions, état. */
  readonly browsers: BrowserBoard;
  readonly browser: LiveBrowser;
  readonly permissions: readonly PermissionRequest[];
  readonly projectCatalogue: ProjectCatalogue;
  readonly ceo: LiveCeo;
  readonly toolLinks: LiveToolLinks;
  readonly claudeImport: ClaudeImportAccess;
  /** Connecteurs de Claude Code (#290) : liste, ajout, retrait, connexion (accord sur l'ordinateur). */
  readonly claudeConnectors: ClaudeConnectorsAccess;
  /** Import des connecteurs de Claude Desktop (#359, v29) : fenêtre Outils seulement, jamais la création d'entreprise. */
  readonly claudeDesktopImport: ClaudeDesktopImportAccess;
  /** Autorisation automatique d'un connecteur (#298) : liste connue, et demande d'accord depuis une demande de permission. */
  readonly connectorTrust: LiveConnectorTrust;
  readonly usage: LiveUsage;
  answerPermission: (
    requestId: Id,
    answer: { allow: boolean; message?: string; alwaysAllow?: true },
  ) => boolean;
  /** Le bridge négocié gère les niveaux par skill (v22+) : « Toujours autoriser » d'une skill est proposé (#209). */
  readonly skillLevelsSupported: boolean;
  interrupt: (agentId: Id) => boolean;
  /** Écrire à un agent en tâche (#421) : possible, ordinateur non relié ou assistant trop ancien. */
  readonly taskMessageAvailability: ReturnType<typeof taskMessageAvailability>;
  sendTaskMessage: (message: TaskMessageInput) => boolean;
  /** La version négociée connaît la pause d'une tâche (#423). */
  readonly taskPauseSupported: boolean;
  pauseTask: (task: { taskId: Id; attemptId: Id }) => boolean;
  /** Demande la reprise ; un échec est rendu dans `pauses`. */
  resumeTask: (taskId: Id) => void;
  requestDispatch: () => void;
  readonly computerCapacity: number | null;
}

/** Ce que la demande de permission sait des connecteurs de Claude Code (#298). */
export interface LiveConnectorTrust {
  /** La version négociée connaît l'autorisation automatique (v28). */
  readonly supported: boolean;
  /** Dernière liste rapportée par le bridge ; `null` si inconnue. */
  readonly connectors: readonly ClaudeConnector[] | null;
  trust: ClaudeConnectorsBridge["trust"];
}

/**
 * Ce qu'on peut faire du navigateur d'un agent : `watch` demande (ou arrête) le flux d'images selon
 * la visibilité de la vue ; les autres renvoient `false` si l'ordinateur n'est pas relié.
 */
export interface LiveBrowser {
  watch: (agentId: Id, visible: boolean) => void;
  /** Image courante d'un agent, hors du contexte (jusqu'à 8 images par seconde) : lue via `useSyncExternalStore`. */
  frames: {
    subscribe: (agentId: Id, listener: () => void) => () => void;
    get: (agentId: Id) => BrowserFrame | null;
  };
  stop: (agentId: Id) => boolean;
  takeOver: (agentId: Id) => boolean;
  resume: (agentId: Id) => boolean;
}

/** États de liaison des outils et les deux demandes possibles ; elles renvoient `false` si rien n'est parti. */
export interface LiveToolLinks {
  readonly state: ToolLinkState;
  link: (tool: ToolRef) => boolean;
  check: (tools: readonly ToolRef[]) => boolean;
}

/** Utilisation de Claude et ce qu'on peut en faire. */
export interface LiveUsage {
  readonly state: ClaudeUsageState;
  /** Version du protocole négociée avec l'assistant ; `null` hors connexion. */
  readonly negotiatedVersion: number | null;
  /** « Compris » : masque l'alerte à 80 % jusqu'à la remise à zéro ou une montée du niveau. */
  acknowledgeAlert: () => void;
}

/** Les décisions du CEO et ce qu'on peut leur demander (voir `CeoDelegation`). */
export interface LiveCeo {
  readonly requests: CeoDelegationState["requests"];
  request: CeoDelegation["request"];
  accept: CeoDelegation["accept"];
  chooseOther: CeoDelegation["chooseOther"];
  team: CeoDelegation["team"];
  dismiss: CeoDelegation["dismiss"];
  onOutcome: CeoDelegation["onOutcome"];
}

/** Lecteur stable de la dernière valeur : les composeurs le lisent à la demande, sans être recréés. */
class Latest<T> {
  constructor(private value: T) {}
  set(value: T): void {
    this.value = value;
  }
  get(): T {
    return this.value;
  }
}

export function useLatest<T>(value: T): () => T {
  const [cell] = useState(() => new Latest(value));
  useEffect(() => cell.set(value), [cell, value]);
  return useCallback(() => cell.get(), [cell]);
}

const LiveWorkContext = createContext<LiveWork | null>(null);

/**
 * Seul endroit qui connaît plusieurs contextes : relie le canal du bridge (`bridge-connection`) à
 * l'activité en direct (`agent-sessions`) et à l'exécution des tâches (`organisation`). Doit être
 * placé sous `OrganisationProvider` et `BridgeConnectionProvider`.
 */
export function LiveWorkProvider({ children }: { children: ReactNode }) {
  const { channel, state } = useSharedBridgeConnection();
  const session = useOrganisationSession();

  // Défense en profondeur (#69) : le site refuse lui-même une demande d'outil interdit à l'agent, sans la
  // montrer, quelle que soit la version de l'assistant. Les agents sont lus à la demande (référence).
  const { agentsByOffice } = useOrganisation();
  const currentAgents = useLatest(agentsByOffice);
  const forbids = useCallback(
    (agentId: string, tool: string) => isToolForbiddenForAgent(currentAgents(), agentId, tool),
    [currentAgents],
  );
  const negotiatedVersion = state.status === "connected" ? state.negotiatedProtocolVersion : null;
  // Lue à chaque lancement : la liste d'outils à demander ne part qu'à un assistant v18 ou plus (#69) ; « Toujours autoriser » (#207) ne part qu'à un assistant v21 ou plus.
  const currentVersion = useLatest(negotiatedVersion);
  // Connecteurs de Claude Code (#298) : la liste sert à la demande de permission et à la mention « accordé
  // automatiquement » du fil, relevée à l'arrivée de chaque appel d'outil (référence, sans recréer le magasin).
  const claudeConnectorsBridge = useMemo(() => composeClaudeConnectors(channel), [channel]);
  const trustSupported = supportsConnectorTrust(negotiatedVersion);
  const connectorList = useClaudeConnectorList(
    claudeConnectorsBridge,
    state.status === "connected" && trustSupported,
  );
  const currentConnectors = useLatest(connectorList);
  const autoAllowedTool = useCallback(
    (tool: string) => {
      const server = mcpServerOfTool(tool);
      return server !== undefined && autoAllowedServers(currentConnectors()).has(server);
    },
    [currentConnectors],
  );
  const live = useMemo(
    () => composeLiveSessions(channel, undefined, forbids, autoAllowedTool),
    [channel, forbids, autoAllowedTool],
  );
  // La liste des agents a changé (organisation chargée, agent embauché) : rejouer le refus sur les
  // demandes déjà en attente. Déclaré après `useLatest`, dont l'effet a déjà mis la liste à jour.
  useEffect(() => {
    live.sessions.refuseForbiddenPending();
  }, [live, agentsByOffice]);
  // Utilisation de Claude (#15) : une seule source ; la pause ferme la porte du répartiteur.
  const usageStore = useMemo(() => composeClaudeUsage(channel), [channel]);
  const usage = useClaudeUsage(usageStore);
  const execution = useMemo(
    () =>
      composeTaskExecution(
        channel,
        session,
        { isPaused: () => usageStore.isPaused() },
        currentVersion,
      ),
    [channel, session, usageStore, currentVersion],
  );
  const computerCapacity = useSyncExternalStore(
    useCallback((listener: () => void) => execution.onCapacityChange(listener), [execution]),
    () => execution.announcedCapacity(),
    () => null,
  );
  const paused = usage.pause !== null;
  const liveUsage = useMemo<LiveUsage>(
    () => ({
      state: usage,
      negotiatedVersion,
      acknowledgeAlert: () => usageStore.acknowledgeAlert(),
    }),
    [usage, negotiatedVersion, usageStore],
  );

  const projectCatalogue = useMemo(() => composeProjectCatalogue(channel), [channel]);
  const toolBridge = useMemo(() => composeToolLink(channel), [channel]);
  const toolLinkState = useToolLinks(toolBridge);
  // Outils déjà installés dans Claude (#148) : demandés à l'ouverture de la boîte d'import, jamais à la connexion.
  const discoveryBridge = useMemo(() => composeToolDiscovery(channel), [channel]);
  // Modèles accessibles au compte (#125) : demandés à l'ouverture d'un sélecteur de modèle, jamais à la
  // connexion. `check` ne dépend que du canal : la réponse ne relance pas la demande.
  const modelBridge = useMemo(() => composeModelAvailability(channel), [channel]);
  const modelAvailability = useModelAvailabilityState(modelBridge);
  const linked = state.status === "connected";
  // Identité stable : une réponse qui la changerait relancerait l'effet des sélecteurs, donc la demande.
  const checkModels = useCallback(() => modelBridge.check(), [modelBridge]);
  const models = useMemo<ModelAvailabilityContextValue>(
    () => ({ availability: modelAvailability, linked, check: checkModels }),
    [modelAvailability, linked, checkModels],
  );

  // Fichiers de l'ordinateur (#124) : lus à la demande par l'aperçu des livrables, jamais par le serveur.
  const deliverableAccess = useMemo(() => composeDeliverableAccess(channel), [channel]);
  const deliverables = useMemo<DeliverableAccessValue>(
    () => ({
      linked,
      // La version négociée décide de la lecture compilée des composants React (#153).
      read: (deliverable, options) =>
        deliverableAccess.read.execute(deliverable, {
          protocolVersion: negotiatedVersion,
          ...(options?.onProgress && { onProgress: options.onProgress }),
          ...(options?.onCompiling && { onCompiling: options.onCompiling }),
        }),
      reveal: (deliverable) => deliverableAccess.reveal.execute(deliverable),
    }),
    [deliverableAccess, linked, negotiatedVersion],
  );

  // Le réglage « Laisser le CEO confier directement » est lu au moment de la décision.
  const { state: company } = useCompany();
  const [autoAssign] = useState(() => new CeoAutoAssignSetting());
  const autoAssignSetting = company.status === "ready" && company.company.ceoAutoAssign;
  useEffect(() => {
    autoAssign.update(autoAssignSetting);
  }, [autoAssign, autoAssignSetting]);
  const delegation = useMemo(
    () =>
      composeCeoDelegation(channel, {
        gate: { isPaused: () => usageStore.isPaused() },
        autoAssign: () => autoAssign.enabled(),
        // La tâche a changé de bureau et d'agent : relire, puis répartir sans attendre 30 s.
        onAssigned: () => {
          void session.refresh();
          void execution.requestDispatch();
        },
      }),
    [channel, session, execution, autoAssign, usageStore],
  );
  const ceoState = useCeoDelegation(delegation);
  // Les actions ne changent pas avec l'état : les écrans peuvent s'y abonner sans se réabonner.
  const ceoActions = useMemo(
    () => ({
      request: (brief: Parameters<CeoDelegation["request"]>[0]) => delegation.request(brief),
      accept: (taskId: string, prompt?: string) => delegation.accept(taskId, prompt),
      chooseOther: (taskId: string, agentId: string) => delegation.chooseOther(taskId, agentId),
      team: () => delegation.team(),
      dismiss: (taskId: string) => delegation.dismiss(taskId),
      onOutcome: (listener: Parameters<CeoDelegation["onOutcome"]>[0]) =>
        delegation.onOutcome(listener),
    }),
    [delegation],
  );

  // Reprise automatique : à la remise à zéro, un passage de répartition (tâches, workflows) et les
  // décisions du CEO en attente repartent sans attendre les 30 s.
  const wasPaused = useRef(false);
  useEffect(() => {
    if (wasPaused.current && !paused) {
      void execution.requestDispatch();
      delegation.resume();
    }
    wasPaused.current = paused;
  }, [paused, execution, delegation]);
  useEffect(() => execution.start(), [execution]);
  useEffect(() => delegation.start(), [delegation]);
  const sessions = useLiveSessions(live.sessions);
  // Réabonne les vues du navigateur après une reconnexion (l'abonnement est propre à la connexion).
  useEffect(() => live.watchBrowser.start(), [live]);
  useEffect(() => live.frames.start(), [live]);

  // Actions du navigateur à identité stable : une vue s'abonne et se désabonne selon sa visibilité, un
  // changement d'identité à chaque image reçue ferait osciller l'abonnement.
  const browserActions = useMemo<LiveBrowser>(
    () => ({
      watch: (agentId, visible) => live.watchBrowser.setVisible(agentId, visible),
      frames: {
        subscribe: (agentId, listener) => live.frames.subscribe(agentId, listener),
        get: (agentId) => live.frames.get(agentId),
      },
      stop: (agentId) => live.controlBrowser.stop(agentId),
      takeOver: (agentId) => live.controlBrowser.takeOver(agentId),
      resume: (agentId) => live.controlBrowser.resume(agentId),
    }),
    [live],
  );

  // Actions stables (liées au seul bridge) : un nouvel état des liaisons ne les recrée pas.
  const toolLinkActions = useMemo(
    () => ({
      link: (tool: ToolRef) => toolBridge.link(tool),
      check: (tools: readonly ToolRef[]) => toolBridge.check(tools),
    }),
    [toolBridge],
  );

  const claudeImport = useMemo<ClaudeImportAccess>(
    () => ({
      available: isToolDiscoveryAvailable({
        status: state.status,
        negotiatedProtocolVersion: negotiatedVersion,
      }),
      bridge: discoveryBridge,
    }),
    [state.status, negotiatedVersion, discoveryBridge],
  );

  const claudeConnectors = useMemo<ClaudeConnectorsAccess>(
    () => ({
      available: isClaudeConnectorsAvailable({
        status: state.status,
        negotiatedProtocolVersion: negotiatedVersion,
      }),
      trustSupported,
      bridge: claudeConnectorsBridge,
    }),
    [state.status, negotiatedVersion, trustSupported, claudeConnectorsBridge],
  );
  const claudeDesktopImport = useMemo<ClaudeDesktopImportAccess>(
    () => ({
      available: isClaudeDesktopImportAvailable({
        status: state.status,
        negotiatedProtocolVersion: negotiatedVersion,
      }),
      bridge: claudeConnectorsBridge,
    }),
    [state.status, negotiatedVersion, claudeConnectorsBridge],
  );
  const connectorTrust = useMemo<LiveConnectorTrust>(
    () => ({
      supported: trustSupported,
      connectors: connectorList,
      trust: (name, trusted) => claudeConnectorsBridge.trust(name, trusted),
    }),
    [trustSupported, connectorList, claudeConnectorsBridge],
  );

  const value = useMemo<LiveWork>(
    () => ({
      linked: state.status === "connected",
      activities: sessions.activities,
      journals: sessions.journals,
      attempts: sessions.attempts,
      pauses: sessions.pauses,
      browsers: sessions.browsers,
      browser: browserActions,
      permissions: sessions.permissions,
      projectCatalogue,
      ceo: { requests: ceoState.requests, ...ceoActions },
      toolLinks: { state: toolLinkState, ...toolLinkActions },
      claudeImport,
      claudeConnectors,
      claudeDesktopImport,
      connectorTrust,
      usage: liveUsage,
      skillLevelsSupported:
        negotiatedVersion !== null && negotiatedVersion >= SKILL_LEVELS_PROTOCOL_VERSION,
      answerPermission: (requestId, answer) => live.answerPermission.execute(requestId, answer),
      interrupt: (agentId) => live.interruptAgent.execute(agentId),
      taskMessageAvailability: taskMessageAvailability({
        status: state.status,
        negotiatedProtocolVersion: negotiatedVersion,
      }),
      sendTaskMessage: (message) => live.sendTaskMessage.execute(message),
      taskPauseSupported: isCommandAllowedAt("task.pause", negotiatedVersion),
      pauseTask: (task) => live.pauseTask.execute(task),
      resumeTask: (taskId) => {
        live.sessions.apply({ type: "task_control_requested", command: "resume", taskId });
        void execution.resume(taskId).then((outcome) => {
          if (outcome.sent) return;
          live.sessions.apply({ type: "task_resume_failed", taskId, message: outcome.message });
        });
      },
      requestDispatch: () => void execution.requestDispatch(),
      computerCapacity,
    }),
    [
      state.status,
      sessions,
      live,
      browserActions,
      execution,
      projectCatalogue,
      ceoState,
      ceoActions,
      toolLinkState,
      toolLinkActions,
      claudeImport,
      claudeConnectors,
      claudeDesktopImport,
      connectorTrust,
      liveUsage,
      negotiatedVersion,
      computerCapacity,
    ],
  );

  return (
    <LiveWorkContext value={value}>
      <ModelAvailabilityProvider value={models}>
        <AssistantVersionProvider version={negotiatedVersion}>
          <DeliverableAccessProvider value={deliverables}>{children}</DeliverableAccessProvider>
        </AssistantVersionProvider>
      </ModelAvailabilityProvider>
    </LiveWorkContext>
  );
}

export function useLiveWork(): LiveWork {
  const value = useContext(LiveWorkContext);
  if (!value) throw new Error("useLiveWork doit être utilisé sous <LiveWorkProvider>.");
  return value;
}
