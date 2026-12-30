import {
  DeleteAgentConversation,
  GetAgentChatContext,
  GetAgentConversation,
  ListAgentConversations,
  RecordAgentChatMessage,
  RecordAgentChatReply,
  StartNewAgentConversation,
} from "../../application/agent-conversation";
import { CreateAgentGroup } from "../../application/create-agent-group";
import { DeleteAgentGroup } from "../../application/delete-agent-group";
import { ListAgentGroups } from "../../application/list-agent-groups";
import { UpdateAgentGroup } from "../../application/update-agent-group";
import { AddCompanyTool } from "../../application/add-company-tool";
import { AcceptMessageProposal } from "../../application/accept-message-proposal";
import { DeclineTaskProposal } from "../../application/decline-task-proposal";
import { GetConversationContext } from "../../application/get-conversation-context";
import { ListConversationMessages } from "../../application/list-conversation-messages";
import { MarkConversationRead } from "../../application/mark-conversation-read";
import { RecordCeoReply } from "../../application/record-ceo-reply";
import { RecordUserMessage } from "../../application/record-user-message";
import { StartNewConversation } from "../../application/start-new-conversation";
import { ApplyCompanyTemplate } from "../../application/apply-company-template";
import { ApplyTaskLifecycleEvent } from "../../application/apply-task-lifecycle-event";
import { AssignTask } from "../../application/assign-task";
import { AssignTaskFromCeo } from "../../application/assign-task-from-ceo";
import { ListCeoTeam } from "../../application/list-ceo-team";
import { AnswerTaskQuestion } from "../../application/answer-task-question";
import { ResumePausedTask } from "../../application/resume-paused-task";
import { ChangeTaskStatus } from "../../application/change-task-status";
import { ListPendingQuestions } from "../../application/list-pending-questions";
import { ClaimTasksForDispatch } from "../../application/claim-tasks-for-dispatch";
import { AddBreakRoom, GetBreakRoom, RemoveBreakRoom } from "../../application/break-room";
import { CloseOffice } from "../../application/close-office";
import { CreateCustomProfile } from "../../application/create-custom-profile";
import { CreateTask } from "../../application/create-task";
import { CreateTaskFromAgent } from "../../application/create-task-from-agent";
import { CreateWorkflowFromAgent } from "../../application/create-workflow-from-agent";
import { DeleteTask } from "../../application/delete-task";
import { DismissAgent } from "../../application/dismiss-agent";
import { GetAgent } from "../../application/get-agent";
import { GetEffectiveTools } from "../../application/get-effective-tools";
import { GetOffice } from "../../application/get-office";
import { GetTask } from "../../application/get-task";
import { HireAgent } from "../../application/hire-agent";
import { HireProfile } from "../../application/hire-profile";
import { DuplicateAgent } from "../../application/duplicate-agent";
import { ListActivity } from "../../application/list-activity";
import { ListDeliverables } from "../../application/list-deliverables";
import { ListAgents } from "../../application/list-agents";
import { ListCatalogue } from "../../application/list-catalogue";
import { ListCompanyTools } from "../../application/list-company-tools";
import { ListFreeSlots } from "../../application/list-free-slots";
import { ListOffices } from "../../application/list-offices";
import { ListTasks } from "../../application/list-tasks";
import { MoveAgent } from "../../application/move-agent";
import { OpenOffice } from "../../application/open-office";
import type { Id } from "@open-space/shared/domain";
import type { CurrentUserProvider } from "../../application/current-user";
import type {
  Clock,
  CompanyUnitOfWork,
  IdGenerator,
  OrganisationStore,
  OrganisationUnitOfWork,
} from "../../application/ports";
import { ResolveCompany, type ResolveCompanyPolicy } from "../../application/resolve-company";
import { ReconcileRunningTasks } from "../../application/reconcile-running-tasks";
import { RemoveCompanyTool } from "../../application/remove-company-tool";
import { CreateRoutine } from "../../application/create-routine";
import { DeleteRoutine } from "../../application/delete-routine";
import { GetRoutine } from "../../application/get-routine";
import { GetRoutineHistory } from "../../application/get-routine-history";
import { ListRoutines } from "../../application/list-routines";
import { ReviseRoutine } from "../../application/revise-routine";
import { RunRoutineNow } from "../../application/run-routine-now";
import { ReviseAgent } from "../../application/revise-agent";
import { RestrictAgent } from "../../application/restrict-agent";
import { AlwaysAllowTool } from "../../application/always-allow-tool";
import { SetAgentPermissions } from "../../application/set-agent-permissions";
import { SetAgentToolAccess } from "../../application/set-agent-tool-access";
import { SetOfficeToolAccess } from "../../application/set-office-tool-access";
import { AddOfficeGuideline } from "../../application/add-office-guideline";
import { RemoveOfficeGuideline } from "../../application/remove-office-guideline";
import { ReviseOfficeGuideline } from "../../application/revise-office-guideline";
import { ReviseTask } from "../../application/revise-task";
import { UpdateCompany } from "../../application/update-company";
import { UpdateAgent } from "../../application/update-agent";
import { UpdateOffice } from "../../application/update-office";
import { UpdateTask } from "../../application/update-task";
import { CreateWorkflow } from "../../application/create-workflow";
import { DeleteWorkflow } from "../../application/delete-workflow";
import { DuplicateWorkflow } from "../../application/duplicate-workflow";
import { GetWorkflow } from "../../application/get-workflow";
import { ListWorkflows } from "../../application/list-workflows";
import { UpdateWorkflow } from "../../application/update-workflow";
import { GetWorkflowRun } from "../../application/get-workflow-run";
import { RetryWorkflowRun } from "../../application/retry-workflow-run";
import { StartWorkflowFromAgent } from "../../application/start-workflow-from-agent";
import { StartWorkflowRun } from "../../application/start-workflow-run";
import { StopWorkflowRun } from "../../application/stop-workflow-run";
import type { ConnectorRegistry } from "../../application/connector-registry";
import { SearchConnectorRegistry } from "../../application/search-connector-registry";
import type { RateLimiter } from "../../application/rate-limiter";
import type { GuardOptions } from "./guards";
import { RATE_LIMITS, type RateLimits } from "./rate-limit-policy";

/** Ports dont dépendent les cas d'usage (adapters Drizzle et Clerk en production, faux en test). */
export interface OrganisationPorts {
  /** Stockage cloisonné : une unité de travail par entreprise. */
  readonly store: OrganisationStore;
  readonly companies: CompanyUnitOfWork;
  /** Identité de la requête en cours (Clerk en production). */
  readonly currentUser: CurrentUserProvider;
  readonly ids: IdGenerator;
  readonly clock: Clock;
  /** Compteur de requêtes partagé entre instances (Postgres en production). */
  readonly rateLimiter: RateLimiter;
  /** Registre officiel des connecteurs MCP (adapter HTTP en production, faux en test). */
  readonly registry: ConnectorRegistry;
}

/**
 * Dépendances des handlers HTTP : la garde, l'identité, la résolution de l'entreprise et, pour une
 * entreprise donnée, les cas d'usage du contexte (`forCompany`).
 */
export interface OrganisationHttpDeps {
  readonly guard: GuardOptions;
  readonly currentUser: CurrentUserProvider;
  readonly rateLimiter: RateLimiter;
  /** Recherche dans le registre des connecteurs (`GET /api/connector-registry`, #195) : pas liée à l'entreprise. */
  readonly searchConnectorRegistry: SearchConnectorRegistry;
  /** Limites par classe de route (`RATE_LIMITS` par défaut). */
  readonly rateLimits: RateLimits;
  /** Valeurs secrètes de l'environnement, masquées des journaux (voir `redact.ts`). */
  readonly secrets: readonly string[];
  readonly resolveCompany: ResolveCompany;
  readonly updateCompany: UpdateCompany;
  /** Cas d'usage liés à l'entreprise : tout ce qu'ils lisent ou écrivent lui appartient. */
  forCompany(companyId: Id): OrganisationUseCases;
}

/** Les cas d'usage du contexte, tous liés à une même entreprise. */
export interface OrganisationUseCases {
  /** Applique un modèle d'entreprise à l'entreprise vide (`POST /api/company/template`, #85). */
  readonly applyCompanyTemplate: ApplyCompanyTemplate;
  /** Outils de l'entreprise et accès en cascade (`/api/company/tools`, `/api/offices/:id/tools`, `/api/agents/:id/tools`, #116). */
  readonly listCompanyTools: ListCompanyTools;
  readonly addCompanyTool: AddCompanyTool;
  readonly removeCompanyTool: RemoveCompanyTool;
  readonly setOfficeToolAccess: SetOfficeToolAccess;
  readonly addOfficeGuideline: AddOfficeGuideline;
  readonly reviseOfficeGuideline: ReviseOfficeGuideline;
  readonly removeOfficeGuideline: RemoveOfficeGuideline;
  readonly setAgentToolAccess: SetAgentToolAccess;
  readonly getEffectiveTools: GetEffectiveTools;
  readonly openOffice: OpenOffice;
  readonly listOffices: ListOffices;
  readonly listFreeSlots: ListFreeSlots;
  readonly getOffice: GetOffice;
  readonly updateOffice: UpdateOffice;
  readonly closeOffice: CloseOffice;
  readonly getBreakRoom: GetBreakRoom;
  readonly addBreakRoom: AddBreakRoom;
  readonly removeBreakRoom: RemoveBreakRoom;
  readonly hireAgent: HireAgent;
  readonly hireProfile: HireProfile;
  /** Copie un agent dans un bureau (`POST /api/agents/:id/duplicate`, #444). */
  readonly duplicateAgent: DuplicateAgent;
  readonly listAgents: ListAgents;
  readonly getAgent: GetAgent;
  readonly updateAgent: UpdateAgent;
  /** Configuration + déplacement d'un agent dans une seule transaction (`PATCH /api/agents/:id`). */
  readonly reviseAgent: ReviseAgent;
  /** Restreint un agent d'avant #69 (`POST /api/agents/:id/restriction`, #185). */
  readonly restrictAgent: RestrictAgent;
  /** Règle les droits d'un agent restreint (`PUT /api/agents/:id/permissions`). */
  readonly setAgentPermissions: SetAgentPermissions;
  /** « Toujours autoriser » (`POST /api/agents/:id/permissions/always-allow`, #207). */
  readonly alwaysAllowTool: AlwaysAllowTool;
  readonly moveAgent: MoveAgent;
  readonly dismissAgent: DismissAgent;
  /** Groupes d'agents d'un bureau (`/api/offices/:id/groups`, `/api/groups/:id`, #413). */
  readonly listAgentGroups: ListAgentGroups;
  readonly createAgentGroup: CreateAgentGroup;
  readonly updateAgentGroup: UpdateAgentGroup;
  readonly deleteAgentGroup: DeleteAgentGroup;
  readonly createTask: CreateTask;
  /** Tâche créée par un agent pendant sa tâche, relayée par l'onglet (`POST /api/tasks/from-agent`, #212). */
  readonly createTaskFromAgent: CreateTaskFromAgent;
  /** Workflow créé par un agent pendant sa tâche (`POST /api/tasks/from-agent`, #213). */
  readonly createWorkflowFromAgent: CreateWorkflowFromAgent;
  /** Workflow lancé par un agent sur une tâche qu'il a créée (`POST /api/tasks/from-agent`, #213). */
  readonly startWorkflowFromAgent: StartWorkflowFromAgent;
  readonly listTasks: ListTasks;
  readonly getTask: GetTask;
  readonly updateTask: UpdateTask;
  readonly assignTask: AssignTask;
  /** Applique la décision du CEO : change le bureau de la tâche (`POST /api/tasks/:id/ceo-assignment`). */
  readonly assignTaskFromCeo: AssignTaskFromCeo;
  /** Équipe parmi laquelle le CEO choisit (`GET /api/ceo/team`). */
  readonly listCeoTeam: ListCeoTeam;
  /** Modification + affectation d'une tâche dans une seule transaction (`PATCH /api/tasks/:id`). */
  readonly reviseTask: ReviseTask;
  readonly changeTaskStatus: ChangeTaskStatus;
  readonly answerTaskQuestion: AnswerTaskQuestion;
  readonly resumePausedTask: ResumePausedTask;
  readonly listPendingQuestions: ListPendingQuestions;
  readonly deleteTask: DeleteTask;
  readonly applyTaskLifecycleEvent: ApplyTaskLifecycleEvent;
  /** Réservation des tâches à envoyer au bridge (`POST /api/tasks/dispatch`). */
  readonly claimTasksForDispatch: ClaimTasksForDispatch;
  /** Tâches en cours dont la session a disparu (`POST /api/tasks/reconcile`). */
  readonly reconcileRunningTasks: ReconcileRunningTasks;
  readonly listActivity: ListActivity;
  readonly listDeliverables: ListDeliverables;
  /** Catalogue fusionné et création d'un profil personnel (`/api/catalogue`). */
  readonly listCatalogue: ListCatalogue;
  readonly createCustomProfile: CreateCustomProfile;
  /** Workflows par défaut et personnels (`/api/workflows`, #71). */
  readonly listWorkflows: ListWorkflows;
  readonly getWorkflow: GetWorkflow;
  readonly createWorkflow: CreateWorkflow;
  readonly updateWorkflow: UpdateWorkflow;
  readonly deleteWorkflow: DeleteWorkflow;
  readonly duplicateWorkflow: DuplicateWorkflow;
  /** Exécution d'un workflow sur une tâche (`/api/tasks/:id/workflow`, #73). */
  readonly startWorkflowRun: StartWorkflowRun;
  readonly getWorkflowRun: GetWorkflowRun;
  readonly retryWorkflowRun: RetryWorkflowRun;
  readonly stopWorkflowRun: StopWorkflowRun;
  /** Routines : tâches programmées ou répétées (`/api/routines`, #122). */
  readonly listRoutines: ListRoutines;
  readonly getRoutine: GetRoutine;
  readonly createRoutine: CreateRoutine;
  readonly reviseRoutine: ReviseRoutine;
  readonly deleteRoutine: DeleteRoutine;
  readonly runRoutineNow: RunRoutineNow;
  readonly getRoutineHistory: GetRoutineHistory;
  /** Discussion avec le CEO et ses propositions de tâche (`/api/conversation`, #126). */
  readonly listConversationMessages: ListConversationMessages;
  readonly getConversationContext: GetConversationContext;
  readonly recordUserMessage: RecordUserMessage;
  readonly recordCeoReply: RecordCeoReply;
  readonly startNewConversation: StartNewConversation;
  readonly getAgentConversation: GetAgentConversation;
  readonly listAgentConversations: ListAgentConversations;
  readonly recordAgentChatMessage: RecordAgentChatMessage;
  readonly recordAgentChatReply: RecordAgentChatReply;
  readonly startNewAgentConversation: StartNewAgentConversation;
  readonly deleteAgentConversation: DeleteAgentConversation;
  readonly getAgentChatContext: GetAgentChatContext;
  readonly markConversationRead: MarkConversationRead;
  readonly acceptMessageProposal: AcceptMessageProposal;
  readonly declineTaskProposal: DeclineTaskProposal;
}

export function createOrganisationHttpDeps(
  { store, companies, currentUser, ids, clock, rateLimiter, registry }: OrganisationPorts,
  guard: GuardOptions,
  policy: ResolveCompanyPolicy,
  options: { rateLimits?: RateLimits; secrets?: readonly string[] } = {},
): OrganisationHttpDeps {
  return {
    guard,
    currentUser,
    rateLimiter,
    searchConnectorRegistry: new SearchConnectorRegistry(registry),
    rateLimits: options.rateLimits ?? RATE_LIMITS,
    secrets: options.secrets ?? [],
    resolveCompany: new ResolveCompany(companies, ids, clock, policy),
    updateCompany: new UpdateCompany(companies, clock),
    forCompany: (companyId) => createUseCases(store.forCompany(companyId), ids, clock),
  };
}

function createUseCases(
  uow: OrganisationUnitOfWork,
  ids: IdGenerator,
  clock: Clock,
): OrganisationUseCases {
  return {
    applyCompanyTemplate: new ApplyCompanyTemplate(uow, ids, clock),
    listCompanyTools: new ListCompanyTools(uow),
    addCompanyTool: new AddCompanyTool(uow),
    removeCompanyTool: new RemoveCompanyTool(uow, clock),
    setOfficeToolAccess: new SetOfficeToolAccess(uow, clock),
    addOfficeGuideline: new AddOfficeGuideline(uow, ids, clock),
    reviseOfficeGuideline: new ReviseOfficeGuideline(uow, clock),
    removeOfficeGuideline: new RemoveOfficeGuideline(uow, clock),
    setAgentToolAccess: new SetAgentToolAccess(uow, clock),
    getEffectiveTools: new GetEffectiveTools(uow),
    openOffice: new OpenOffice(uow, ids, clock),
    listOffices: new ListOffices(uow),
    listFreeSlots: new ListFreeSlots(uow),
    getOffice: new GetOffice(uow),
    updateOffice: new UpdateOffice(uow, ids, clock),
    closeOffice: new CloseOffice(uow, ids, clock),
    getBreakRoom: new GetBreakRoom(uow),
    addBreakRoom: new AddBreakRoom(uow, clock),
    removeBreakRoom: new RemoveBreakRoom(uow),
    hireAgent: new HireAgent(uow, ids, clock),
    hireProfile: new HireProfile(uow, ids, clock),
    duplicateAgent: new DuplicateAgent(uow, ids, clock),
    listAgents: new ListAgents(uow),
    getAgent: new GetAgent(uow),
    updateAgent: new UpdateAgent(uow, ids, clock),
    reviseAgent: new ReviseAgent(uow, ids, clock),
    restrictAgent: new RestrictAgent(uow, clock),
    setAgentPermissions: new SetAgentPermissions(uow, clock),
    alwaysAllowTool: new AlwaysAllowTool(uow, clock),
    moveAgent: new MoveAgent(uow, ids, clock),
    dismissAgent: new DismissAgent(uow, ids, clock),
    listAgentGroups: new ListAgentGroups(uow),
    createAgentGroup: new CreateAgentGroup(uow, ids, clock),
    updateAgentGroup: new UpdateAgentGroup(uow, clock),
    deleteAgentGroup: new DeleteAgentGroup(uow),
    createTask: new CreateTask(uow, ids, clock),
    createTaskFromAgent: new CreateTaskFromAgent(uow, ids, clock),
    createWorkflowFromAgent: new CreateWorkflowFromAgent(uow, ids, clock),
    startWorkflowFromAgent: new StartWorkflowFromAgent(uow, ids, clock),
    listTasks: new ListTasks(uow, clock),
    getTask: new GetTask(uow),
    updateTask: new UpdateTask(uow, ids, clock),
    assignTask: new AssignTask(uow, ids, clock),
    assignTaskFromCeo: new AssignTaskFromCeo(uow, ids, clock),
    listCeoTeam: new ListCeoTeam(uow, clock),
    reviseTask: new ReviseTask(uow, ids, clock),
    changeTaskStatus: new ChangeTaskStatus(uow, ids, clock),
    answerTaskQuestion: new AnswerTaskQuestion(uow, ids, clock),
    resumePausedTask: new ResumePausedTask(uow, ids, clock),
    listPendingQuestions: new ListPendingQuestions(uow),
    deleteTask: new DeleteTask(uow, ids, clock),
    applyTaskLifecycleEvent: new ApplyTaskLifecycleEvent(uow, ids, clock),
    claimTasksForDispatch: new ClaimTasksForDispatch(uow, ids, clock),
    reconcileRunningTasks: new ReconcileRunningTasks(uow, ids, clock),
    listActivity: new ListActivity(uow),
    listDeliverables: new ListDeliverables(uow),
    listCatalogue: new ListCatalogue(uow),
    createCustomProfile: new CreateCustomProfile(uow, ids, clock),
    listWorkflows: new ListWorkflows(uow),
    getWorkflow: new GetWorkflow(uow),
    createWorkflow: new CreateWorkflow(uow, ids, clock),
    updateWorkflow: new UpdateWorkflow(uow, clock),
    deleteWorkflow: new DeleteWorkflow(uow),
    duplicateWorkflow: new DuplicateWorkflow(uow, ids, clock),
    startWorkflowRun: new StartWorkflowRun(uow, ids, clock),
    getWorkflowRun: new GetWorkflowRun(uow),
    retryWorkflowRun: new RetryWorkflowRun(uow, ids, clock),
    stopWorkflowRun: new StopWorkflowRun(uow, ids, clock),
    listRoutines: new ListRoutines(uow, clock),
    getRoutine: new GetRoutine(uow, clock),
    createRoutine: new CreateRoutine(uow, ids, clock),
    reviseRoutine: new ReviseRoutine(uow, ids, clock),
    deleteRoutine: new DeleteRoutine(uow),
    runRoutineNow: new RunRoutineNow(uow, ids, clock),
    getRoutineHistory: new GetRoutineHistory(uow),
    listConversationMessages: new ListConversationMessages(uow),
    getConversationContext: new GetConversationContext(uow),
    recordUserMessage: new RecordUserMessage(uow, ids, clock),
    recordCeoReply: new RecordCeoReply(uow, ids, clock),
    startNewConversation: new StartNewConversation(uow, ids, clock),
    getAgentConversation: new GetAgentConversation(uow),
    listAgentConversations: new ListAgentConversations(uow),
    recordAgentChatMessage: new RecordAgentChatMessage(uow, ids, clock),
    recordAgentChatReply: new RecordAgentChatReply(uow, ids, clock),
    startNewAgentConversation: new StartNewAgentConversation(uow, ids, clock),
    deleteAgentConversation: new DeleteAgentConversation(uow),
    getAgentChatContext: new GetAgentChatContext(uow),
    markConversationRead: new MarkConversationRead(uow, clock),
    acceptMessageProposal: new AcceptMessageProposal(uow, ids, clock),
    declineTaskProposal: new DeclineTaskProposal(uow, clock),
  };
}
