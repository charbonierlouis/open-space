"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { AgentCapability, Id, SkillLevels } from "@open-space/shared/domain";
import {
  INITIAL_ORGANISATION_STATE,
  selectFocusedOffice,
  type OrganisationSession,
  type OrganisationState,
} from "../application/organisation-session";
import type { AgentGroupFailure } from "../application/agent-groups-from-browser";
import type { AgentGroup, AgentGroupDraft } from "../domain/agent-group";
import type { BreakRoomFailure } from "../application/break-room-from-browser";
import type { Agent } from "../domain/agent";
import type { BreakRoom } from "../domain/break-room";
import type { FloorSlot } from "../domain/floor-slot";
import type { Office, OfficeChanges, OfficeDraft } from "../domain/office";
import type { ModelChoice } from "../domain/model-choice";
import type { Result } from "../domain/result";
import type { CapabilityLevels } from "../domain/tool-policy";
import type {
  AgentRevisionRequest,
  OrganisationApiFailure,
  QuestionAnswerRequest,
  TaskCreationRequest,
  TaskStatusChange,
} from "../application/organisation-api";
import type { PendingQuestionItem } from "../application/list-pending-questions";
import type { TaskChangeFailure } from "../application/task-commands-from-browser";
import type { TaskDraft, TaskView } from "../domain/task";
import type { AlwaysAllowed } from "../application/always-allow-tool";
import type { AgentChangeFailure } from "../application/revise-agent-from-browser";
import type {
  AgentDuplicationChoices,
  DuplicateAgentFailure,
} from "../application/duplicate-agent-from-browser";
import type { HireFromCatalogueFailure } from "../application/hire-from-catalogue";
import type {
  ChangeOfficeFailure,
  OfficeGuidelineFailure,
} from "../application/change-office-from-browser";
import type { OpenOfficeFailure } from "../application/open-office-from-browser";
import { sessionRestoredSignal } from "./session-loss";
import { composeOrganisationSession } from "./compose-organisation-session";

/**
 * Interface de l'état de l'Organisation pour l'UI et la scène 3D.
 *
 * - `status` : `loading` | `ready` | `unavailable` (API ou base indisponible : afficher le bureau
 *   par défaut ; `offices` est alors vide).
 * - `offices` : bureaux dans l'ordre de création ; `agentsByOffice[office.id]` : ses agents.
 * - `focusedOfficeId` / `focusedOffice` : bureau ciblé, `null` = vue d'ensemble de l'étage.
 * - `focusOffice(id)` (clic sur un bureau de la scène ou de la liste), `showFloor()`,
 *   `openOffice(draft)` (le bureau créé rejoint `offices` sans rechargement), `reload()`.
 * - `updateOffice(id, changes)` (renommer, changer d'ambiance) et `closeOffice(id)` (bureau vide) :
 *   l'état est mis à jour sans rechargement.
 * - `addOfficeGuideline(officeId, text)`, `reviseOfficeGuideline(officeId, guidelineId, text)` et
 *   `removeOfficeGuideline(officeId, guidelineId)` : consignes d'un bureau (#445) ; le bureau à jour
 *   remplace l'ancien.
 * - `groups` (et `groupsStatus`) : groupes d'agents de tous les bureaux (#414) ; `createAgentGroup`,
 *   `updateAgentGroup` et `deleteAgentGroup` les modifient sans rechargement ;
 *   `assignTaskToGroup(taskId, groupId)` confie une tâche au premier membre libre.
 * - `breakRoom` : la salle de pause (#250) ou `null` ; `addBreakRoom(slot)` et `removeBreakRoom()`.
 * - `duplicateAgent(sourceId, choices)` : copie un agent dans un bureau (#444) ; même file que les
 *   recrutements.
 * - `hireAgent(profileId, officeId)` : recrute un profil du catalogue ; l'agent rejoint
 *   `agentsByOffice[officeId]` sans rechargement.
 * - `changeAgentModel(id, choice)` : change le modèle Claude d'un agent (prend effet à la prochaine tâche).
 * - `restrictAgent(id, capabilities)` : restreint un agent d'avant les permissions (#185), définitif ;
 *   l'agent renvoyé remplace l'ancien dans la liste.
 * - `setAgentPermissions(id, levels, connectorLevels?)` : règle les droits d'un agent : un niveau
 *   `never` | `ask` | `auto` par capacité (agent restreint ; `undefined` : inchangés) et/ou par
 *   connecteur (#207) et/ou par skill (#209) ; effet à sa prochaine tâche.
 * - `alwaysAllow(id, tool, skill?)` : « Toujours autoriser » (#207), passe en `auto` la capacité ou le
 *   connecteur d'un outil demandé ; l'agent renvoyé remplace l'ancien.
 * - `updateAgent(id, revision)` (fiche : prénom, métier, couleur, façon de travailler, consignes, et
 *   bureau) et `dismissAgent(id)` (renvoi) : l'état est mis à jour sans rechargement.
 * - `tasks` : toutes les tâches (rechargées après chaque événement de l'ordinateur) ; `createTask`,
 *   `updateTask`, `assignTask`, `unassignTask`, `changeTaskStatus` et `deleteTask` les modifient
 *   sans rechargement, le refus de l'API (message affichable) revenant dans le résultat.
 */
export interface UseOrganisation extends OrganisationState {
  readonly focusedOffice: Office | null;
  focusOffice: (id: Id) => void;
  showFloor: () => void;
  openOffice: (draft: OfficeDraft) => Promise<Result<Office, OpenOfficeFailure>>;
  updateOffice: (id: Id, changes: OfficeChanges) => Promise<Result<Office, ChangeOfficeFailure>>;
  closeOffice: (id: Id) => Promise<Result<void, ChangeOfficeFailure>>;
  addOfficeGuideline: (
    officeId: Id,
    text: string,
  ) => Promise<Result<Office, OfficeGuidelineFailure>>;
  reviseOfficeGuideline: (
    officeId: Id,
    guidelineId: Id,
    text: string,
  ) => Promise<Result<Office, OfficeGuidelineFailure>>;
  removeOfficeGuideline: (
    officeId: Id,
    guidelineId: Id,
  ) => Promise<Result<Office, OfficeGuidelineFailure>>;
  createAgentGroup: (
    officeId: Id,
    draft: AgentGroupDraft,
  ) => Promise<Result<AgentGroup, AgentGroupFailure>>;
  updateAgentGroup: (
    groupId: Id,
    changes: Partial<AgentGroupDraft>,
  ) => Promise<Result<AgentGroup, AgentGroupFailure>>;
  deleteAgentGroup: (groupId: Id) => Promise<Result<void, AgentGroupFailure>>;
  addBreakRoom: (slot: FloorSlot) => Promise<Result<BreakRoom, BreakRoomFailure>>;
  removeBreakRoom: () => Promise<Result<void, BreakRoomFailure>>;
  hireAgent: (
    profileId: string,
    officeId: Id,
    model?: ModelChoice,
  ) => Promise<Result<Agent, HireFromCatalogueFailure>>;
  duplicateAgent: (
    sourceId: Id,
    choices: AgentDuplicationChoices,
  ) => Promise<Result<Agent, DuplicateAgentFailure>>;
  changeAgentModel: (id: Id, choice: ModelChoice) => Promise<Result<Agent, AgentChangeFailure>>;
  restrictAgent: (
    id: Id,
    capabilities: readonly AgentCapability[],
  ) => Promise<Result<Agent, AgentChangeFailure>>;
  setAgentPermissions: (
    id: Id,
    levels: CapabilityLevels | undefined,
    skillLevels?: SkillLevels,
  ) => Promise<Result<Agent, AgentChangeFailure>>;
  alwaysAllow: (
    id: Id,
    tool: string,
    skill?: string,
  ) => Promise<Result<AlwaysAllowed, AgentChangeFailure>>;
  updateAgent: (
    id: Id,
    revision: AgentRevisionRequest,
  ) => Promise<Result<Agent, AgentChangeFailure>>;
  dismissAgent: (id: Id) => Promise<Result<void, AgentChangeFailure>>;
  createTask: (request: TaskCreationRequest) => Promise<Result<TaskView, TaskChangeFailure>>;
  updateTask: (id: Id, changes: Partial<TaskDraft>) => Promise<Result<TaskView, TaskChangeFailure>>;
  assignTask: (id: Id, agentId: Id) => Promise<Result<TaskView, TaskChangeFailure>>;
  assignTaskToGroup: (id: Id, groupId: Id) => Promise<Result<TaskView, TaskChangeFailure>>;
  unassignTask: (id: Id) => Promise<Result<TaskView, TaskChangeFailure>>;
  changeTaskStatus: (
    id: Id,
    change: TaskStatusChange,
  ) => Promise<Result<TaskView, TaskChangeFailure>>;
  /** Répond à la question d'un agent (#260), ce qui relance sa tâche. */
  answerQuestion: (
    id: Id,
    request: QuestionAnswerRequest,
  ) => Promise<Result<TaskView, TaskChangeFailure>>;
  /** Questions en attente (#262), lues au serveur à chaque appel. */
  listPendingQuestions: () => Promise<
    Result<readonly PendingQuestionItem[], OrganisationApiFailure>
  >;
  deleteTask: (id: Id) => Promise<Result<void, TaskChangeFailure>>;
  reload: () => void;
  /** Relecture silencieuse (l'interface ne bouge pas) ; renvoie l'état qui en résulte. */
  refresh: () => Promise<OrganisationState>;
}

const SessionContext = createContext<OrganisationSession | null>(null);

/** Adapter React : compose la session, charge les données au montage et la partage à ses enfants. */
export function OrganisationProvider({ children }: { children: ReactNode }) {
  const [session] = useState(composeOrganisationSession);

  useEffect(() => {
    void session.load();
  }, [session]);

  // Session rétablie après un 401 : les lectures qui avaient échoué sont relancées, au même endroit.
  useEffect(() => sessionRestoredSignal.subscribe(() => void session.load()), [session]);

  return <SessionContext value={session}>{children}</SessionContext>;
}

export function useOrganisation(): UseOrganisation {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useOrganisation doit être utilisé sous <OrganisationProvider>.");

  // Stable tant que la session l'est : sinon `useSyncExternalStore` se réabonnerait à chaque rendu.
  const subscribe = useCallback((listener: () => void) => session.subscribe(listener), [session]);
  const state = useSyncExternalStore(
    subscribe,
    () => session.getState(),
    () => INITIAL_ORGANISATION_STATE,
  );
  const focusOffice = useCallback((id: Id) => session.focusOffice(id), [session]);
  const showFloor = useCallback(() => session.showFloor(), [session]);
  const openOffice = useCallback((draft: OfficeDraft) => session.openOffice(draft), [session]);
  const updateOffice = useCallback(
    (id: Id, changes: OfficeChanges) => session.updateOffice(id, changes),
    [session],
  );
  const closeOffice = useCallback((id: Id) => session.closeOffice(id), [session]);
  const addOfficeGuideline = useCallback(
    (officeId: Id, text: string) => session.addOfficeGuideline(officeId, text),
    [session],
  );
  const reviseOfficeGuideline = useCallback(
    (officeId: Id, guidelineId: Id, text: string) =>
      session.reviseOfficeGuideline(officeId, guidelineId, text),
    [session],
  );
  const removeOfficeGuideline = useCallback(
    (officeId: Id, guidelineId: Id) => session.removeOfficeGuideline(officeId, guidelineId),
    [session],
  );
  const createAgentGroup = useCallback(
    (officeId: Id, draft: AgentGroupDraft) => session.createAgentGroup(officeId, draft),
    [session],
  );
  const updateAgentGroup = useCallback(
    (groupId: Id, changes: Partial<AgentGroupDraft>) => session.updateAgentGroup(groupId, changes),
    [session],
  );
  const deleteAgentGroup = useCallback(
    (groupId: Id) => session.deleteAgentGroup(groupId),
    [session],
  );
  const addBreakRoom = useCallback((slot: FloorSlot) => session.addBreakRoom(slot), [session]);
  const removeBreakRoom = useCallback(() => session.removeBreakRoom(), [session]);
  const hireAgent = useCallback(
    (profileId: string, officeId: Id, model?: ModelChoice) =>
      session.hireAgent(profileId, officeId, model),
    [session],
  );
  const duplicateAgent = useCallback(
    (sourceId: Id, choices: AgentDuplicationChoices) => session.duplicateAgent(sourceId, choices),
    [session],
  );
  const changeAgentModel = useCallback(
    (id: Id, choice: ModelChoice) => session.changeAgentModel(id, choice),
    [session],
  );
  const restrictAgent = useCallback(
    (id: Id, capabilities: readonly AgentCapability[]) => session.restrictAgent(id, capabilities),
    [session],
  );
  const setAgentPermissions = useCallback(
    (id: Id, levels: CapabilityLevels | undefined, skillLevels?: SkillLevels) =>
      session.setAgentPermissions(id, levels, skillLevels),
    [session],
  );
  const alwaysAllow = useCallback(
    (id: Id, tool: string, skill?: string) =>
      skill === undefined ? session.alwaysAllow(id, tool) : session.alwaysAllow(id, tool, skill),
    [session],
  );
  const updateAgent = useCallback(
    (id: Id, revision: AgentRevisionRequest) => session.updateAgent(id, revision),
    [session],
  );
  const dismissAgent = useCallback((id: Id) => session.dismissAgent(id), [session]);
  const createTask = useCallback(
    (request: TaskCreationRequest) => session.createTask(request),
    [session],
  );
  const updateTask = useCallback(
    (id: Id, changes: Partial<TaskDraft>) => session.updateTask(id, changes),
    [session],
  );
  const assignTask = useCallback(
    (id: Id, agentId: Id) => session.assignTask(id, agentId),
    [session],
  );
  const assignTaskToGroup = useCallback(
    (id: Id, groupId: Id) => session.assignTaskToGroup(id, groupId),
    [session],
  );
  const unassignTask = useCallback((id: Id) => session.unassignTask(id), [session]);
  const changeTaskStatus = useCallback(
    (id: Id, change: TaskStatusChange) => session.changeTaskStatus(id, change),
    [session],
  );
  const answerQuestion = useCallback(
    (id: Id, request: QuestionAnswerRequest) => session.answerQuestion(id, request),
    [session],
  );
  const listPendingQuestions = useCallback(() => session.listPendingQuestions(), [session]);
  const deleteTask = useCallback((id: Id) => session.deleteTask(id), [session]);
  const reload = useCallback(() => void session.load(), [session]);
  const refresh = useCallback(async () => {
    await session.refresh();
    return session.getState();
  }, [session]);

  return useMemo(
    () => ({
      ...state,
      focusedOffice: selectFocusedOffice(state),
      focusOffice,
      showFloor,
      openOffice,
      updateOffice,
      closeOffice,
      addOfficeGuideline,
      reviseOfficeGuideline,
      removeOfficeGuideline,
      createAgentGroup,
      updateAgentGroup,
      deleteAgentGroup,
      addBreakRoom,
      removeBreakRoom,
      hireAgent,
      duplicateAgent,
      changeAgentModel,
      restrictAgent,
      setAgentPermissions,
      alwaysAllow,
      updateAgent,
      dismissAgent,
      createTask,
      updateTask,
      assignTask,
      assignTaskToGroup,
      unassignTask,
      changeTaskStatus,
      answerQuestion,
      listPendingQuestions,
      deleteTask,
      reload,
      refresh,
    }),
    [
      state,
      focusOffice,
      showFloor,
      openOffice,
      updateOffice,
      closeOffice,
      addOfficeGuideline,
      reviseOfficeGuideline,
      removeOfficeGuideline,
      createAgentGroup,
      updateAgentGroup,
      deleteAgentGroup,
      addBreakRoom,
      removeBreakRoom,
      hireAgent,
      duplicateAgent,
      changeAgentModel,
      restrictAgent,
      setAgentPermissions,
      alwaysAllow,
      updateAgent,
      dismissAgent,
      createTask,
      updateTask,
      assignTask,
      assignTaskToGroup,
      unassignTask,
      changeTaskStatus,
      answerQuestion,
      listPendingQuestions,
      deleteTask,
      reload,
      refresh,
    ],
  );
}

/**
 * Session de l'Organisation, pour la composition (`src/app`) : le travail en direct la recharge
 * après chaque écriture que le serveur fait à la suite d'un événement de l'ordinateur.
 */
export function useOrganisationSession(): OrganisationSession {
  const session = useContext(SessionContext);
  if (!session) {
    throw new Error("useOrganisationSession doit être utilisé sous <OrganisationProvider>.");
  }
  return session;
}
