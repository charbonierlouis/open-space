import { ApplyTaskLifecycleEvent } from "../../application/apply-task-lifecycle-event";
import { AssignTask } from "../../application/assign-task";
import { ChangeTaskStatus } from "../../application/change-task-status";
import { ClaimTasksForDispatch } from "../../application/claim-tasks-for-dispatch";
import { CloseOffice } from "../../application/close-office";
import { CreateCustomProfile } from "../../application/create-custom-profile";
import { CreateTask } from "../../application/create-task";
import { DeleteTask } from "../../application/delete-task";
import { DismissAgent } from "../../application/dismiss-agent";
import { GetAgent } from "../../application/get-agent";
import { GetOffice } from "../../application/get-office";
import { GetTask } from "../../application/get-task";
import { HireAgent } from "../../application/hire-agent";
import { ListActivity } from "../../application/list-activity";
import { ListAgents } from "../../application/list-agents";
import { ListCatalogue } from "../../application/list-catalogue";
import { ListFreeSlots } from "../../application/list-free-slots";
import { ListOffices } from "../../application/list-offices";
import { ListTasks } from "../../application/list-tasks";
import { MoveAgent } from "../../application/move-agent";
import { OpenOffice } from "../../application/open-office";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "../../application/ports";
import { ReconcileRunningTasks } from "../../application/reconcile-running-tasks";
import { ReviseAgent } from "../../application/revise-agent";
import { ReviseTask } from "../../application/revise-task";
import { UpdateAgent } from "../../application/update-agent";
import { UpdateOffice } from "../../application/update-office";
import { UpdateTask } from "../../application/update-task";
import type { GuardOptions } from "./guards";

/** Ports dont dépendent les cas d'usage (adapters Drizzle en production, faux en test). */
export interface OrganisationPorts {
  readonly uow: OrganisationUnitOfWork;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}

/** Dépendances des handlers HTTP : la garde et les cas d'usage du contexte. */
export interface OrganisationHttpDeps {
  readonly guard: GuardOptions;
  readonly openOffice: OpenOffice;
  readonly listOffices: ListOffices;
  readonly listFreeSlots: ListFreeSlots;
  readonly getOffice: GetOffice;
  readonly updateOffice: UpdateOffice;
  readonly closeOffice: CloseOffice;
  readonly hireAgent: HireAgent;
  readonly listAgents: ListAgents;
  readonly getAgent: GetAgent;
  readonly updateAgent: UpdateAgent;
  /** Configuration + déplacement d'un agent dans une seule transaction (`PATCH /api/agents/:id`). */
  readonly reviseAgent: ReviseAgent;
  readonly moveAgent: MoveAgent;
  readonly dismissAgent: DismissAgent;
  readonly createTask: CreateTask;
  readonly listTasks: ListTasks;
  readonly getTask: GetTask;
  readonly updateTask: UpdateTask;
  readonly assignTask: AssignTask;
  /** Modification + affectation d'une tâche dans une seule transaction (`PATCH /api/tasks/:id`). */
  readonly reviseTask: ReviseTask;
  readonly changeTaskStatus: ChangeTaskStatus;
  readonly deleteTask: DeleteTask;
  readonly applyTaskLifecycleEvent: ApplyTaskLifecycleEvent;
  /** Réservation des tâches à envoyer au bridge (`POST /api/tasks/dispatch`). */
  readonly claimTasksForDispatch: ClaimTasksForDispatch;
  /** Tâches en cours dont la session a disparu (`POST /api/tasks/reconcile`). */
  readonly reconcileRunningTasks: ReconcileRunningTasks;
  readonly listActivity: ListActivity;
  /** Catalogue fusionné et création d'un profil personnel (`/api/catalogue`). */
  readonly listCatalogue: ListCatalogue;
  readonly createCustomProfile: CreateCustomProfile;
}

export function createOrganisationHttpDeps(
  { uow, ids, clock }: OrganisationPorts,
  guard: GuardOptions,
): OrganisationHttpDeps {
  return {
    guard,
    openOffice: new OpenOffice(uow, ids, clock),
    listOffices: new ListOffices(uow),
    listFreeSlots: new ListFreeSlots(uow),
    getOffice: new GetOffice(uow),
    updateOffice: new UpdateOffice(uow, ids, clock),
    closeOffice: new CloseOffice(uow, ids, clock),
    hireAgent: new HireAgent(uow, ids, clock),
    listAgents: new ListAgents(uow),
    getAgent: new GetAgent(uow),
    updateAgent: new UpdateAgent(uow, ids, clock),
    reviseAgent: new ReviseAgent(uow, ids, clock),
    moveAgent: new MoveAgent(uow, ids, clock),
    dismissAgent: new DismissAgent(uow, ids, clock),
    createTask: new CreateTask(uow, ids, clock),
    listTasks: new ListTasks(uow),
    getTask: new GetTask(uow),
    updateTask: new UpdateTask(uow, ids, clock),
    assignTask: new AssignTask(uow, ids, clock),
    reviseTask: new ReviseTask(uow, ids, clock),
    changeTaskStatus: new ChangeTaskStatus(uow, ids, clock),
    deleteTask: new DeleteTask(uow, ids, clock),
    applyTaskLifecycleEvent: new ApplyTaskLifecycleEvent(uow, ids, clock),
    claimTasksForDispatch: new ClaimTasksForDispatch(uow, ids, clock),
    reconcileRunningTasks: new ReconcileRunningTasks(uow, ids, clock),
    listActivity: new ListActivity(uow),
    listCatalogue: new ListCatalogue(uow),
    createCustomProfile: new CreateCustomProfile(uow, ids, clock),
  };
}
