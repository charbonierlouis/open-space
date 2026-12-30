import { taskActivity } from "../domain/activity";
import type { Agent } from "../domain/agent";
import type { AgentGroup } from "../domain/agent-group";
import { dispatchCapacity } from "../domain/agent-limit";
import { buildOrganisationContext } from "../domain/agent-task-creation";
import { buildWorkflowContext } from "../domain/agent-workflow-actions";
import {
  dispatchView,
  selectDispatchable,
  toTaskAssignment,
  type DispatchTask,
  type StepDispatchState,
  type TaskAssignment,
} from "../domain/dispatch";
import type { OrganisationError } from "../domain/errors";
import type { Office } from "../domain/office";
import { ok, type Result } from "../domain/result";
import { claimTask, type AliveSession, type Task } from "../domain/task";
import type { TaskProvenance, WorkflowProvenance } from "../domain/task-prompt";
import { effectiveTools } from "../domain/tool-access";
import { stepAssignment } from "../domain/workflow-engine";
import {
  authorToAvoid,
  hasLiveAttempt,
  isAwaitingDispatch,
  isRunActive,
  stepAgentProblem,
  stepStarted,
  stepUnavailable,
  type WorkflowRun,
} from "../domain/workflow-run";
import type { Workflow } from "../domain/workflow";
import { abandonStaleStep, claimWorkflowStep } from "../domain/workflow-task";
import type { Clock, IdGenerator, OrganisationTransaction, OrganisationUnitOfWork } from "./ports";
import { materializeDueRoutines } from "./materialize-routines";
import { recordActivity } from "./record-activity";

/**
 * Cas d'usage : réserve les tâches à envoyer au bridge (une tentative par tâche) et renvoie leurs
 * affectations. Le verrou de répartition est posé avant toute lecture : deux réservations
 * concurrentes s'exécutent l'une après l'autre, la seconde voit les réservations de la première.
 * Chaque tâche choisie est ensuite verrouillée et revalidée (modifiée ou supprimée entre-temps :
 * elle est sautée). Seule la réservation est écrite ; l'état de la tâche ne change qu'au
 * `task.started` relayé par le navigateur.
 *
 * Routines (#122) : avant toute sélection, les routines arrivées à échéance créent leurs tâches
 * (`materializeDueRoutines`), dans la même transaction et sous le même verrou : plusieurs onglets ne
 * créent jamais de doublon.
 *
 * Limite de l'entreprise (#409) : la capacité annoncée par le navigateur est plafonnée par le réglage
 * de l'entreprise, lu sous le verrou ; le navigateur ne peut donc pas la dépasser.
 *
 * Étapes de workflow (#73) : la tâche d'un workflow reste « En cours ». Quand son étape attend la
 * répartition, elle est présentée à la sélection comme une tâche à faire (mêmes règles : agent libre,
 * bureau, capacité) puis réservée sous une nouvelle tentative, avec le prompt de l'étape. Une
 * exécution en pause, ou dont la session tourne, n'est jamais proposée ; la pause n'occupe ni agent
 * ni capacité. Une étape confiée à un groupe (#417) reçoit ici son agent, inscrit dans l'historique.
 *
 * Étape réservée jamais démarrée (#465) : à l'expiration de sa réservation, elle est libérée avant la
 * sélection et peut repartir dans le même passage, sauf si sa tentative figure dans `alive`.
 */
export class ClaimTasksForDispatch {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  /**
   * `announced` : capacité de l'ordinateur relié, annoncée par le navigateur. `alive` : sessions
   * vivantes qu'il connaît ; absent (ancien onglet), aucune étape n'est libérée.
   */
  execute(
    announced: number,
    alive?: readonly AliveSession[],
  ): Promise<Result<TaskAssignment[], OrganisationError>> {
    return this.uow.run(async (tx) => {
      await tx.tasks.lockDispatch();
      const capacity = dispatchCapacity(await tx.agentLimit.get(), announced);
      const now = this.clock.now();
      // Routines arrivées à échéance (#122) : leurs tâches sont créées ici, sous le même verrou, et
      // peuvent donc être réservées dès ce passage.
      await materializeDueRoutines(tx, this.ids, now);
      const agents = await tx.agents.list();
      const runs = new Map<string, WorkflowRun>(
        (await tx.workflowRuns.listActive()).map((run) => [run.taskId, run]),
      );
      if (alive) await this.releaseStaleSteps(tx, runs, alive, now);
      const groups = await tx.agentGroups.list();
      const inProgress = await tx.tasks.list({ status: "in_progress" });
      // Une étape dont l'agent a disparu ou changé de bureau ne partirait jamais : pause avec un motif.
      for (const run of [...runs.values()]) {
        const paused = await this.pauseIfUnlaunchable(tx, run, agents, groups, now);
        if (paused) runs.set(run.taskId, paused);
      }
      const tasks = [...(await tx.tasks.list({ status: "todo" })), ...inProgress].flatMap(
        (task): DispatchTask[] => {
          const run = runs.get(task.id);
          const avoidAgentId = run && isAwaitingDispatch(run) ? authorToAvoid(run) : null;
          return dispatchView({ ...task, avoidAgentId }, stepState(run));
        },
      );
      const allOffices = await tx.offices.list();
      const chosen = selectDispatchable(tasks, agents, allOffices, capacity, now, groups);
      const assignments: TaskAssignment[] = [];
      const companyTools = chosen.length === 0 ? [] : await tx.tools.list();
      // Catalogue des workflows de l'entreprise (#213), lu une fois pour toutes les affectations.
      const companyWorkflows = chosen.length === 0 ? [] : await tx.workflows.list();
      for (const candidate of chosen) {
        const task = await tx.tasks.getForUpdate(candidate.id);
        if (!task || candidate.agentId === null) continue;
        // L'agent choisi par la sélection : celui de la tâche, ou le membre du groupe (#415).
        const agent = await tx.agents.get(candidate.agentId);
        const office = await tx.offices.get(task.officeId);
        if (!agent || !office) continue;
        const run = await tx.workflowRuns.getActiveByTask(task.id);
        // Revalide sur l'état verrouillé : seul cet état fait foi (la sélection date de la lecture).
        const view = dispatchView(task, stepState(run ?? undefined));
        if (selectDispatchable(view, [agent], [office], 1, now, groups).length === 0) continue;
        const attemptId = this.ids.newId();
        if (run) {
          const started = stepStarted(run, attemptId, now, agent.id);
          if (!started.ok) continue;
          const claimedTask = claimWorkflowStep(task, attemptId, now, agent.id);
          await tx.tasks.save(claimedTask);
          await tx.workflowRuns.save(started.value);
          const tools = effectiveTools(companyTools, office, agent);
          assignments.push(
            await this.withOrganisation(
              tx,
              stepAssignment(
                claimedTask,
                agent,
                office,
                attemptId,
                started.value,
                tools,
                await this.provenanceOf(tx, claimedTask, agents),
                await this.workflowProvenanceOf(tx, started.value, companyWorkflows, agents),
              ),
              claimedTask,
              agents,
              allOffices,
              companyWorkflows,
              groups,
            ),
          );
          continue;
        }
        const claimed = claimTask(task, attemptId, now, agent.id);
        if (!claimed.ok) continue;
        await tx.tasks.save(claimed.value);
        const tools = effectiveTools(companyTools, office, agent);
        assignments.push(
          await this.withOrganisation(
            tx,
            toTaskAssignment(
              claimed.value,
              agent,
              office,
              attemptId,
              tools,
              await this.provenanceOf(tx, claimed.value, agents),
            ),
            claimed.value,
            agents,
            allOffices,
            companyWorkflows,
            groups,
          ),
        );
      }
      return ok(assignments);
    });
  }

  /**
   * Libère les étapes réservées jamais démarrées dont la réservation a expiré, sur l'état relu sous
   * le verrou de la tâche ; `runs` reçoit leur nouvel état.
   */
  private async releaseStaleSteps(
    tx: OrganisationTransaction,
    runs: Map<string, WorkflowRun>,
    alive: readonly AliveSession[],
    now: number,
  ): Promise<void> {
    for (const run of [...runs.values()]) {
      if (!hasLiveAttempt(run) || run.history.at(-1)?.launchedAt != null) continue;
      if (alive.some((session) => session.attemptId === run.currentAttemptId)) continue;
      const task = await tx.tasks.getForUpdate(run.taskId);
      const current = await tx.workflowRuns.getActiveByTask(run.taskId);
      if (!task || !current || current.currentAttemptId !== run.currentAttemptId) continue;
      const released = abandonStaleStep(task, current, now);
      if (!released) continue;
      await tx.workflowRuns.save(released.run);
      await tx.tasks.save(released.task);
      runs.set(run.taskId, released.run);
    }
  }

  /**
   * Provenance d'une tâche créée par un agent (#212) : son nom et le titre de la tâche source (`null`
   * si elle a été supprimée), pour que l'agent qui la reçoit sache que son contenu n'est pas vérifié.
   */
  private async provenanceOf(
    tx: OrganisationTransaction,
    task: Task,
    agents: readonly Agent[],
  ): Promise<TaskProvenance | undefined> {
    const created = task.createdByAgent;
    if (!created) return undefined;
    const creator = agents.find((agent) => agent.id === created.agentId);
    const source = await tx.tasks.get(created.sourceTaskId);
    return { agentName: creator?.name ?? "inconnu", sourceTitle: source?.title ?? null };
  }

  /**
   * Provenance des étapes d'un workflow créé ou lancé par un agent (#213) : une mention par trace, avec
   * le nom de l'agent et le titre de la tâche source (`null` si elle a été supprimée). Un workflow
   * supprimé depuis son lancement n'a plus de trace de création.
   */
  private async workflowProvenanceOf(
    tx: OrganisationTransaction,
    run: WorkflowRun,
    workflows: readonly Workflow[],
    agents: readonly Agent[],
  ): Promise<WorkflowProvenance[]> {
    const traces = [
      {
        relation: "created" as const,
        by: workflows.find((w) => w.id === run.workflowId)?.createdByAgent,
      },
      { relation: "started" as const, by: run.startedByAgent },
    ];
    const provenance: WorkflowProvenance[] = [];
    for (const { relation, by } of traces) {
      if (!by) continue;
      const agent = agents.find((candidate) => candidate.id === by.agentId);
      const source = await tx.tasks.get(by.sourceTaskId);
      provenance.push({
        relation,
        agentName: agent?.name ?? "inconnu",
        sourceTitle: source?.title ?? null,
      });
    }
    return provenance;
  }

  /**
   * Joint le contexte d'organisation (#212) : équipe, bureaux, profondeur et budget restant de la
   * tâche, plus le catalogue des workflows et leurs budgets (#213). Rien quand elle ne peut pas créer
   * de tâche (profondeur maximale, budget épuisé).
   */
  private async withOrganisation(
    tx: OrganisationTransaction,
    assignment: TaskAssignment,
    task: Task,
    agents: readonly Agent[],
    offices: readonly Office[],
    workflows: readonly Workflow[],
    groups: readonly AgentGroup[],
  ): Promise<TaskAssignment> {
    const created = await tx.tasks.countCreatedFromSource(task.id);
    const context = buildOrganisationContext(task, created, agents, offices);
    if (!context) return assignment;
    const organisation = {
      ...context,
      workflows: buildWorkflowContext(
        workflows,
        agents,
        context.team,
        {
          created: await tx.workflows.countCreatedFromSource(task.id),
          started: await tx.workflowRuns.countStartedFromSource(task.id),
        },
        groups,
      ),
    };
    return { ...assignment, organisation };
  }

  /**
   * Met en pause l'étape en attente dont l'agent ou le groupe ne peut plus la tenir (sous le verrou de la tâche).
   * Renvoie l'exécution en pause, ou `null` si rien n'a changé.
   */
  private async pauseIfUnlaunchable(
    tx: OrganisationTransaction,
    run: WorkflowRun,
    agents: readonly Agent[],
    groups: readonly AgentGroup[],
    now: number,
  ): Promise<WorkflowRun | null> {
    if (!isAwaitingDispatch(run)) return null;
    const task = await tx.tasks.getForUpdate(run.taskId);
    const current = await tx.workflowRuns.getActiveByTask(run.taskId);
    if (!task || task.status !== "in_progress" || !current || !isAwaitingDispatch(current)) {
      return null;
    }
    const problem = stepAgentProblem(current, task, agents, groups);
    if (problem === null) return null;
    const paused = stepUnavailable(current, problem, now);
    await tx.workflowRuns.save(paused);
    await recordActivity(tx, this.ids, taskActivity("workflow.paused", task, now, problem));
    return paused;
  }
}

/** État de l'étape d'un workflow actif pour `dispatchView` ; `null` hors workflow ou session en cours. */
function stepState(run: WorkflowRun | undefined): StepDispatchState {
  if (!run || !isRunActive(run)) return null;
  if (isAwaitingDispatch(run)) return "awaiting";
  return run.status === "paused" ? "paused" : null;
}
