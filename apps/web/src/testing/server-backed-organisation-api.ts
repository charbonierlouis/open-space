import { toTaskView } from "./to-task-view";
import type {
  CeoAssignmentRequest,
  OrganisationApiFailure,
  QuestionAnswerRequest,
  TaskCreationRequest,
  TaskList,
  TaskStatusChange,
} from "@/features/organisation/application/organisation-api";
import { AnswerTaskQuestion } from "@/features/organisation/application/answer-task-question";
import { ApplyTaskLifecycleEvent } from "@/features/organisation/application/apply-task-lifecycle-event";
import { ClaimTasksForDispatch } from "@/features/organisation/application/claim-tasks-for-dispatch";
import { AssignTaskFromCeo } from "@/features/organisation/application/assign-task-from-ceo";
import { ListCeoTeam } from "@/features/organisation/application/list-ceo-team";
import type { CeoTeamMember } from "@/features/organisation/domain/ceo-team";
import { AssignTask } from "@/features/organisation/application/assign-task";
import { ChangeTaskStatus } from "@/features/organisation/application/change-task-status";
import { CreateTask } from "@/features/organisation/application/create-task";
import { DeleteTask } from "@/features/organisation/application/delete-task";
import { ListTasks, MAX_TASK_PAGE_SIZE } from "@/features/organisation/application/list-tasks";
import { ResumePausedTask } from "@/features/organisation/application/resume-paused-task";
import { ReconcileRunningTasks } from "@/features/organisation/application/reconcile-running-tasks";
import { ReviseTask } from "@/features/organisation/application/revise-task";
import type { TaskAssignment, TaskResumption } from "@/features/organisation/domain/dispatch";
import type { OrganisationError } from "@/features/organisation/domain/errors";
import { err, ok, type Result } from "@/features/organisation/domain/result";
import {
  type AliveSession,
  type ReportedSession,
  type Task,
  type TaskDraft,
  type TaskView,
} from "@/features/organisation/domain/task";
import type { TaskLifecycleEvent } from "@/features/organisation/domain/task-lifecycle";
import { FakeOrganisationApi } from "./fake-organisation-api";
import type { OrganisationWorld } from "./organisation-world";

const rejection = (error: OrganisationError): OrganisationApiFailure => ({
  kind: "rejected",
  code: error.code,
  message: error.message,
});

/**
 * Faux de `OrganisationApi` adossé aux **vrais cas d'usage serveur** (réservation, relais,
 * réconciliation) sur le monde en mémoire : permet de tester le navigateur et le serveur ensemble,
 * sans HTTP. `relayFailure` simule une panne du relais **avant** d'écrire (le serveur ne voit rien).
 */
export class ServerBackedOrganisationApi extends FakeOrganisationApi {
  constructor(private readonly world: OrganisationWorld) {
    super();
  }

  /** Une écriture de tâche : panne injectée, sinon le vrai cas d'usage et son résultat en vue. */
  private async task(
    run: () => Promise<Result<Task, OrganisationError>>,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    if (this.taskFailure) return err(this.taskFailure);
    const result = await run();
    return result.ok ? ok(toTaskView(result.value)) : err(rejection(result.error));
  }

  override async listTasks(): Promise<Result<TaskList, OrganisationApiFailure>> {
    if (this.readFailure) return err(this.readFailure);
    if (this.taskFailure) return err(this.taskFailure);
    const page = await new ListTasks(this.world.uow, this.world.clock).execute({
      limit: MAX_TASK_PAGE_SIZE,
    });
    return page.ok
      ? ok({ tasks: page.value.tasks.map(toTaskView), truncated: false })
      : err(rejection(page.error));
  }

  override createTask(
    request: TaskCreationRequest,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.task(() => new CreateTask(...this.world.deps).execute(request));
  }

  override updateTask(
    taskId: string,
    changes: Partial<TaskDraft>,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.task(() => new ReviseTask(...this.world.deps).execute(taskId, { changes }));
  }

  override assignTask(
    taskId: string,
    agentId: string,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.task(() => new AssignTask(...this.world.deps).execute(taskId, agentId));
  }

  override assignTaskToGroup(
    taskId: string,
    groupId: string,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.task(() =>
      new ReviseTask(...this.world.deps).execute(taskId, { changes: {}, groupId }),
    );
  }

  override assignTaskFromCeo(
    taskId: string,
    request: CeoAssignmentRequest,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.task(() =>
      new AssignTaskFromCeo(...this.world.deps).execute(taskId, { kind: "assign", ...request }),
    );
  }

  override async listCeoTeam(): Promise<Result<readonly CeoTeamMember[], OrganisationApiFailure>> {
    if (this.readFailure) return err(this.readFailure);
    const team = await new ListCeoTeam(this.world.uow, this.world.clock).execute();
    return team.ok ? ok(team.value) : err(rejection(team.error));
  }

  override unassignTask(taskId: string): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.task(() => new AssignTask(...this.world.deps).execute(taskId, null));
  }

  override changeTaskStatus(
    taskId: string,
    change: TaskStatusChange,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    const feedback = change.action === "rework" ? change.feedback : undefined;
    return this.task(() =>
      new ChangeTaskStatus(...this.world.deps).execute(taskId, change.action, feedback),
    );
  }

  override answerQuestion(
    taskId: string,
    request: QuestionAnswerRequest,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.task(() => new AnswerTaskQuestion(...this.world.deps).execute(taskId, request));
  }

  override async deleteTask(taskId: string): Promise<Result<void, OrganisationApiFailure>> {
    if (this.taskFailure) return err(this.taskFailure);
    const deleted = await new DeleteTask(...this.world.deps).execute(taskId);
    return deleted.ok ? ok(undefined) : err(rejection(deleted.error));
  }

  override async relayLifecycleEvent(
    event: TaskLifecycleEvent,
  ): Promise<Result<{ readonly outcome: "applied" | "ignored" }, OrganisationApiFailure>> {
    this.relayed.push(event);
    if (this.relayFailure) return err(this.relayFailure);
    const applied = await new ApplyTaskLifecycleEvent(...this.world.deps).execute(event);
    return applied.ok ? ok(applied.value) : err(rejection(applied.error));
  }

  override async claimTasks(
    capacity: number,
    alive?: readonly AliveSession[],
  ): Promise<Result<readonly TaskAssignment[], OrganisationApiFailure>> {
    this.claimRequests.push(capacity);
    this.claimAlive.push(alive);
    if (this.claimFailure) return err(this.claimFailure);
    const claimed = await new ClaimTasksForDispatch(...this.world.deps).execute(capacity, alive);
    return claimed.ok ? ok(claimed.value) : err(rejection(claimed.error));
  }

  override async resumeTask(
    taskId: string,
    capacity: number,
  ): Promise<Result<TaskResumption, OrganisationApiFailure>> {
    this.resumeRequests.push({ taskId, capacity });
    const resumed = await new ResumePausedTask(...this.world.deps).execute(taskId, capacity);
    return resumed.ok ? ok(resumed.value) : err(rejection(resumed.error));
  }

  override async reconcile(
    alive: readonly ReportedSession[],
  ): Promise<Result<{ readonly lost: readonly string[] }, OrganisationApiFailure>> {
    this.reconciled.push(alive);
    if (this.reconcileFailure) return err(this.reconcileFailure);
    const result = await new ReconcileRunningTasks(...this.world.deps).execute({ alive });
    return result.ok ? ok(result.value) : err(rejection(result.error));
  }
}
