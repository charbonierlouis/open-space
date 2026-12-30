import type { AgentCapability } from "@open-space/shared/domain";
import type {
  CeoAssignmentRequest,
  DeliverablePage,
  AgentRevisionRequest,
  HireAgentRequest,
  DuplicateAgentRequest,
  OrganisationApi,
  OrganisationApiFailure,
  QuestionAnswerRequest,
  TaskCreationRequest,
  TaskList,
  TaskStatusChange,
} from "@/features/organisation/application/organisation-api";
import type { AlwaysAllowed } from "@/features/organisation/application/always-allow-tool";
import type { Agent } from "@/features/organisation/domain/agent";
import type { AgentGroup } from "@/features/organisation/domain/agent-group";
import type { CapabilityLevels } from "@/features/organisation/domain/tool-policy";
import type { ModelChoice } from "@/features/organisation/domain/model-choice";
import type { PendingQuestionItem } from "@/features/organisation/application/list-pending-questions";
import type { CeoTeamMember } from "@/features/organisation/domain/ceo-team";
import type { TaskAssignment, TaskResumption } from "@/features/organisation/domain/dispatch";
import type { ReportedSession, TaskDraft, TaskView } from "@/features/organisation/domain/task";
import type { TaskLifecycleEvent } from "@/features/organisation/domain/task-lifecycle";
import type { BreakRoom } from "@/features/organisation/domain/break-room";
import type { FloorSlot } from "@/features/organisation/domain/floor-slot";
import type { RecruitmentProfile } from "@/features/organisation/domain/recruitment-catalogue";
import type { Office } from "@/features/organisation/domain/office";
import { err, ok, type Result } from "@/features/organisation/domain/result";

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

type Reply<T> = Result<T, OrganisationApiFailure>;

/**
 * Faux du port `OrganisationApi` dont **chaque appel reste en attente** jusqu'à ce que le test le
 * résolve : permet de rejouer les courses entre chargements et créations (réponses dans le
 * désordre). Les appels sont numérotés dans l'ordre où ils sont faits.
 */
export class ControllableOrganisationApi implements OrganisationApi {
  private readonly officeReads: Deferred<Reply<readonly Office[]>>[] = [];
  private readonly agentReads: Deferred<Reply<readonly Agent[]>>[] = [];
  private readonly taskReads: Deferred<Reply<TaskList>>[] = [];
  private readonly creations: Deferred<Reply<Office>>[] = [];
  private readonly updates: Deferred<Reply<Office>>[] = [];
  private readonly closings: Deferred<Reply<void>>[] = [];
  private readonly hirings: Deferred<Reply<Agent>>[] = [];
  private readonly revisions: Deferred<Reply<Agent>>[] = [];
  private readonly dismissals: Deferred<Reply<void>>[] = [];
  private readonly relays: Deferred<Reply<{ readonly outcome: "applied" | "ignored" }>>[] = [];
  private readonly claims: Deferred<Reply<readonly TaskAssignment[]>>[] = [];
  private readonly reconciliations: Deferred<Reply<{ readonly lost: readonly string[] }>>[] = [];
  private readonly taskCalls: Deferred<Reply<unknown>>[] = [];
  /** Appels de tâche reçus (méthode et arguments), dans l'ordre. */
  readonly taskRequests: { method: string; args: readonly unknown[] }[] = [];
  /** Capacités demandées à `claimTasks`, dans l'ordre. */
  readonly claimRequests: number[] = [];
  /** Événements relayés, dans l'ordre. */
  readonly relayRequests: TaskLifecycleEvent[] = [];
  /** Listes de sessions vivantes rapportées à `reconcile`, dans l'ordre. */
  readonly reconcileRequests: (readonly ReportedSession[])[] = [];
  /** Révisions d'agent reçues (identifiant et demande), dans l'ordre. */
  readonly reviseRequests: { id: string; revision: AgentRevisionRequest }[] = [];
  /** Renvois d'agent reçus (identifiants), dans l'ordre. */
  readonly dismissRequests: string[] = [];
  /** Demandes de recrutement reçues, dans l'ordre. */
  readonly hireRequests: HireAgentRequest[] = [];

  /** Nombre de chargements démarrés (un chargement = une lecture des bureaux + une des agents). */
  get loadCount(): number {
    return this.officeReads.length;
  }

  get creationCount(): number {
    return this.creations.length;
  }

  get updateCount(): number {
    return this.updates.length;
  }

  get closeCount(): number {
    return this.closings.length;
  }

  get hireCount(): number {
    return this.hirings.length;
  }

  get reviseCount(): number {
    return this.revisions.length;
  }

  get dismissCount(): number {
    return this.dismissals.length;
  }

  get relayCount(): number {
    return this.relays.length;
  }

  /** Nombre d'appels de tâche (création, modification, affectation, statut, suppression ; la lecture est celle d'un chargement). */
  get taskCallCount(): number {
    return this.taskCalls.length;
  }

  get claimCount(): number {
    return this.claims.length;
  }

  get reconcileCount(): number {
    return this.reconciliations.length;
  }

  private taskCall<T>(method: string, ...args: unknown[]): Promise<Reply<T>> {
    this.taskRequests.push({ method, args });
    const call = deferred<Reply<unknown>>();
    this.taskCalls.push(call);
    return call.promise as Promise<Reply<T>>;
  }

  /** La lecture des tâches fait partie d'un chargement : `settleLoad` / `failLoad` la terminent. */
  listTasks(): Promise<Reply<TaskList>> {
    const call = deferred<Reply<TaskList>>();
    this.taskReads.push(call);
    return call.promise;
  }

  /** Les livrables ne font pas partie des scénarios pilotés : page vide, tout de suite. */
  async listDeliverables(): Promise<Reply<DeliverablePage>> {
    return ok({ deliverables: [], nextOffset: null });
  }

  createTask(request: TaskCreationRequest): Promise<Reply<TaskView>> {
    return this.taskCall("createTask", request);
  }

  updateTask(taskId: string, changes: Partial<TaskDraft>): Promise<Reply<TaskView>> {
    return this.taskCall("updateTask", taskId, changes);
  }

  assignTask(taskId: string, agentId: string): Promise<Reply<TaskView>> {
    return this.taskCall("assignTask", taskId, agentId);
  }

  assignTaskToGroup(taskId: string, groupId: string): Promise<Reply<TaskView>> {
    return this.taskCall("assignTaskToGroup", taskId, groupId);
  }

  assignTaskFromCeo(taskId: string, request: CeoAssignmentRequest): Promise<Reply<TaskView>> {
    return this.taskCall("assignTaskFromCeo", taskId, request);
  }

  listCeoTeam(): Promise<Reply<readonly CeoTeamMember[]>> {
    return Promise.resolve(ok([]));
  }

  unassignTask(taskId: string): Promise<Reply<TaskView>> {
    return this.taskCall("unassignTask", taskId);
  }

  changeTaskStatus(taskId: string, change: TaskStatusChange): Promise<Reply<TaskView>> {
    return this.taskCall("changeTaskStatus", taskId, change);
  }

  answerQuestion(taskId: string, request: QuestionAnswerRequest): Promise<Reply<TaskView>> {
    return this.taskCall("answerQuestion", taskId, request);
  }

  listPendingQuestions(): Promise<Reply<readonly PendingQuestionItem[]>> {
    return Promise.resolve(ok([]));
  }

  deleteTask(taskId: string): Promise<Reply<void>> {
    return this.taskCall("deleteTask", taskId);
  }

  /** Termine l'appel de tâche n° `index` avec cette valeur (`undefined` pour une suppression). */
  settleTaskCall(index: number, value: unknown): void {
    this.taskCalls[index]!.resolve(ok(value));
  }

  failTaskCall(index: number, failure: OrganisationApiFailure): void {
    this.taskCalls[index]!.resolve(err(failure));
  }

  relayLifecycleEvent(
    event: TaskLifecycleEvent,
  ): Promise<Reply<{ readonly outcome: "applied" | "ignored" }>> {
    this.relayRequests.push(event);
    const call = deferred<Reply<{ readonly outcome: "applied" | "ignored" }>>();
    this.relays.push(call);
    return call.promise;
  }

  claimTasks(capacity: number): Promise<Reply<readonly TaskAssignment[]>> {
    this.claimRequests.push(capacity);
    const call = deferred<Reply<readonly TaskAssignment[]>>();
    this.claims.push(call);
    return call.promise;
  }

  resumeTask(taskId: string, capacity: number): Promise<Reply<TaskResumption>> {
    return this.taskCall("resumeTask", taskId, { capacity }) as never;
  }

  reconcile(
    alive: readonly ReportedSession[],
  ): Promise<Reply<{ readonly lost: readonly string[] }>> {
    this.reconcileRequests.push(alive);
    const call = deferred<Reply<{ readonly lost: readonly string[] }>>();
    this.reconciliations.push(call);
    return call.promise;
  }

  settleRelay(index: number, outcome: "applied" | "ignored" = "applied"): void {
    this.relays[index]!.resolve(ok({ outcome }));
  }

  failRelay(index: number, failure: OrganisationApiFailure): void {
    this.relays[index]!.resolve(err(failure));
  }

  settleClaim(index: number, assignments: readonly TaskAssignment[]): void {
    this.claims[index]!.resolve(ok(assignments));
  }

  failClaim(index: number, failure: OrganisationApiFailure): void {
    this.claims[index]!.resolve(err(failure));
  }

  settleReconcile(index: number, lost: readonly string[] = []): void {
    this.reconciliations[index]!.resolve(ok({ lost }));
  }

  failReconcile(index: number, failure: OrganisationApiFailure): void {
    this.reconciliations[index]!.resolve(err(failure));
  }

  listOffices(): Promise<Reply<readonly Office[]>> {
    const call = deferred<Reply<readonly Office[]>>();
    this.officeReads.push(call);
    return call.promise;
  }

  listAgents(): Promise<Reply<readonly Agent[]>> {
    const call = deferred<Reply<readonly Agent[]>>();
    this.agentReads.push(call);
    return call.promise;
  }

  /** Les emplacements libres sont déduits de l'état : la session n'appelle pas ce port. */
  listFreeSlots(): Promise<Reply<readonly FloorSlot[]>> {
    throw new Error("listFreeSlots n'est pas utilisé par ce faux.");
  }

  /** Sans salle de pause, tout de suite : elle ne retarde pas les courses rejouées ici. */
  async getBreakRoom(): Promise<Reply<BreakRoom | null>> {
    return ok(null);
  }

  /** Sans groupe, tout de suite, comme la salle de pause. */
  async listGroups(): Promise<Reply<readonly AgentGroup[]>> {
    return ok([]);
  }

  createGroup(): Promise<Reply<AgentGroup>> {
    throw new Error("createGroup n'est pas utilisé par ce faux.");
  }

  updateGroup(): Promise<Reply<AgentGroup>> {
    throw new Error("updateGroup n'est pas utilisé par ce faux.");
  }

  deleteGroup(): Promise<Reply<void>> {
    throw new Error("deleteGroup n'est pas utilisé par ce faux.");
  }

  addBreakRoom(): Promise<Reply<BreakRoom>> {
    throw new Error("addBreakRoom n'est pas utilisé par ce faux.");
  }

  removeBreakRoom(): Promise<Reply<void>> {
    throw new Error("removeBreakRoom n'est pas utilisé par ce faux.");
  }

  listCatalogue(): Promise<Reply<readonly RecruitmentProfile[]>> {
    throw new Error("listCatalogue n'est pas utilisé par ce faux.");
  }

  createCustomProfile(): Promise<Reply<RecruitmentProfile>> {
    throw new Error("createCustomProfile n'est pas utilisé par ce faux.");
  }

  createOffice(): Promise<Reply<Office>> {
    const call = deferred<Reply<Office>>();
    this.creations.push(call);
    return call.promise;
  }

  updateOffice(): Promise<Reply<Office>> {
    const call = deferred<Reply<Office>>();
    this.updates.push(call);
    return call.promise;
  }

  addOfficeGuideline(): Promise<Reply<Office>> {
    throw new Error("addOfficeGuideline n'est pas utilisé par ce faux.");
  }

  reviseOfficeGuideline(): Promise<Reply<Office>> {
    throw new Error("reviseOfficeGuideline n'est pas utilisé par ce faux.");
  }

  removeOfficeGuideline(): Promise<Reply<Office>> {
    throw new Error("removeOfficeGuideline n'est pas utilisé par ce faux.");
  }

  closeOffice(): Promise<Reply<void>> {
    const call = deferred<Reply<void>>();
    this.closings.push(call);
    return call.promise;
  }

  hireAgent(request: HireAgentRequest): Promise<Reply<Agent>> {
    this.hireRequests.push(request);
    const call = deferred<Reply<Agent>>();
    this.hirings.push(call);
    return call.promise;
  }

  readonly duplicateRequests: { sourceId: string; request: DuplicateAgentRequest }[] = [];
  readonly duplications: Deferred<Reply<Agent>>[] = [];

  duplicateAgent(sourceId: string, request: DuplicateAgentRequest): Promise<Reply<Agent>> {
    this.duplicateRequests.push({ sourceId, request });
    const call = deferred<Reply<Agent>>();
    this.duplications.push(call);
    return call.promise;
  }

  settleDuplication(index: number, agent: Agent): void {
    this.duplications[index]!.resolve(ok(agent));
  }

  reviseAgent(id: string, revision: AgentRevisionRequest): Promise<Reply<Agent>> {
    this.reviseRequests.push({ id, revision });
    const call = deferred<Reply<Agent>>();
    this.revisions.push(call);
    return call.promise;
  }

  readonly modelRequests: { id: string; choice: ModelChoice }[] = [];
  readonly modelChanges: Deferred<Reply<Agent>>[] = [];

  changeAgentModel(id: string, choice: ModelChoice): Promise<Reply<Agent>> {
    this.modelRequests.push({ id, choice });
    const call = deferred<Reply<Agent>>();
    this.modelChanges.push(call);
    return call.promise;
  }

  readonly restrictRequests: { id: string; capabilities: readonly AgentCapability[] }[] = [];
  readonly restrictions: Deferred<Reply<Agent>>[] = [];

  readonly permissionRequests: { id: string; levels: CapabilityLevels }[] = [];
  readonly permissionChanges: Deferred<Reply<Agent>>[] = [];

  /** « Toujours autoriser » (#207) : non piloté par ce double, refus d'indisponibilité. */
  async alwaysAllow(): Promise<Reply<AlwaysAllowed>> {
    return err({ kind: "unavailable" });
  }

  setAgentPermissions(id: string, levels: CapabilityLevels): Promise<Reply<Agent>> {
    this.permissionRequests.push({ id, levels });
    const call = deferred<Reply<Agent>>();
    this.permissionChanges.push(call);
    return call.promise;
  }

  restrictAgent(id: string, capabilities: readonly AgentCapability[]): Promise<Reply<Agent>> {
    this.restrictRequests.push({ id, capabilities });
    const call = deferred<Reply<Agent>>();
    this.restrictions.push(call);
    return call.promise;
  }

  dismissAgent(id: string): Promise<Reply<void>> {
    this.dismissRequests.push(id);
    const call = deferred<Reply<void>>();
    this.dismissals.push(call);
    return call.promise;
  }

  settleRevision(index: number, agent: Agent): void {
    this.revisions[index]!.resolve(ok(agent));
  }

  failRevision(index: number, failure: OrganisationApiFailure): void {
    this.revisions[index]!.resolve(err(failure));
  }

  settleDismissal(index: number): void {
    this.dismissals[index]!.resolve(ok(undefined));
  }

  failDismissal(index: number, failure: OrganisationApiFailure): void {
    this.dismissals[index]!.resolve(err(failure));
  }

  settleHire(index: number, agent: Agent): void {
    this.hirings[index]!.resolve(ok(agent));
  }

  failHire(index: number, failure: OrganisationApiFailure): void {
    this.hirings[index]!.resolve(err(failure));
  }

  /** Fait rejeter la promesse du recrutement n° `index` (adapter défaillant, hors contrat). */
  rejectHire(index: number, error: unknown): void {
    this.hirings[index]!.reject(error);
  }

  /** Termine le chargement n° `index` avec ces données. */
  settleLoad(
    index: number,
    offices: readonly Office[],
    agents: readonly Agent[] = [],
    tasks: readonly TaskView[] = [],
  ): void {
    this.officeReads[index]!.resolve(ok(offices));
    this.agentReads[index]!.resolve(ok(agents));
    this.taskReads[index]!.resolve(ok({ tasks, truncated: false }));
  }

  /** Fait échouer le chargement n° `index` (API indisponible). */
  failLoad(index: number): void {
    this.officeReads[index]!.resolve(err({ kind: "unavailable" }));
    this.agentReads[index]!.resolve(err({ kind: "unavailable" }));
    this.taskReads[index]!.resolve(err({ kind: "unavailable" }));
  }

  settleCreation(index: number, office: Office): void {
    this.creations[index]!.resolve(ok(office));
  }

  settleUpdate(index: number, office: Office): void {
    this.updates[index]!.resolve(ok(office));
  }

  failUpdate(index: number, failure: OrganisationApiFailure): void {
    this.updates[index]!.resolve(err(failure));
  }

  settleClose(index: number): void {
    this.closings[index]!.resolve(ok(undefined));
  }

  failClose(index: number, failure: OrganisationApiFailure): void {
    this.closings[index]!.resolve(err(failure));
  }

  failCreation(index: number, failure: OrganisationApiFailure): void {
    this.creations[index]!.resolve(err(failure));
  }
}
