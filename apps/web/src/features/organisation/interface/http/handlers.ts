import type { Id } from "@open-space/shared/domain";
import type { z } from "zod";
import { customProfileToRecruitment, type CustomProfileDraft } from "../../domain/custom-profile";
import type { OrganisationError } from "../../domain/errors";
import type { Result } from "../../domain/result";
import {
  activityDto,
  agentDto,
  assignmentDto,
  officeDto,
  profileDto,
  slotDto,
  taskDto,
} from "./dto";
import type { OrganisationHttpDeps } from "./deps";
import { apiError, jsonResponse, organisationErrorResponse } from "./errors";
import { guardRequest } from "./guards";
import {
  RELAYED_EVENT_TYPES,
  bridgeEventSchema,
  eventType,
  toLifecycleEvent,
} from "./lifecycle-event";
import { readJsonBody } from "./read-json-body";
import {
  DEFAULT_ACTIVITY_LIMIT,
  activityQuerySchema,
  agentCreateSchema,
  agentUpdateSchema,
  customProfileCreateSchema,
  agentsQuerySchema,
  dispatchSchema,
  officeCreateSchema,
  officeUpdateSchema,
  parseId,
  reconcileSchema,
  taskCreateSchema,
  taskTransitionSchema,
  taskUpdateSchema,
  tasksQuerySchema,
} from "./schemas";

// Un handler = `(request, deps, params?) => Promise<Response>`, testable sans Next : les route
// handlers de `src/app/api` ne font que les appeler. Chacun applique la garde d'accès, valide la
// forme (zod), appelle un cas d'usage puis traduit le résultat (DTO ou erreur HTTP).

type Outcome<T> = { ok: true; value: T } | { ok: false; response: Response };

/** Enveloppe commune : garde d'accès, puis erreurs imprévues en 500 générique (journalisées). */
export async function handle(
  request: Request,
  deps: OrganisationHttpDeps,
  run: () => Promise<Response>,
): Promise<Response> {
  const refused = guardRequest(request, deps.guard);
  if (refused) return refused;
  try {
    return await run();
  } catch (error) {
    console.error(
      "[organisation] erreur interne :",
      error instanceof Error ? error.message : error,
    );
    return apiError("internal_error", "Erreur interne du serveur.");
  }
}

const notFound = () => apiError("not_found", "Ressource introuvable.");

function validate<S extends z.ZodType>(schema: S, input: unknown): Outcome<z.output<S>> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { ok: true, value: parsed.data };
  const path = parsed.error.issues[0]?.path.join(".");
  // Ni la valeur reçue ni le nom d'une clé inconnue ne sont renvoyés.
  return { ok: false, response: apiError("bad_request", "Requête invalide.", path || undefined) };
}

async function validateBody<S extends z.ZodType>(
  request: Request,
  schema: S,
): Promise<Outcome<z.output<S>>> {
  const body = await readJsonBody(request);
  return body.ok ? validate(schema, body.value) : body;
}

const validateQuery = <S extends z.ZodType>(request: Request, schema: S) =>
  validate(schema, Object.fromEntries(new URL(request.url).searchParams));

/** Un identifiant de chemin qui n'est pas un UUID ne peut pas exister : 404. */
const pathId = (value: string): Outcome<Id> => {
  const id = parseId(value);
  return id ? { ok: true, value: id } : { ok: false, response: notFound() };
};

function respond<T>(
  result: Result<T, OrganisationError>,
  success: (value: T) => Response,
): Response {
  return result.ok ? success(result.value) : organisationErrorResponse(result.error);
}

const created = (location: string, body: unknown) =>
  jsonResponse(201, body, { Location: location });
const noContent = () =>
  new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

// --- Bureaux -------------------------------------------------------------------------------------

export const listOffices = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async () =>
    respond(await deps.listOffices.execute(), (offices) =>
      jsonResponse(200, { offices: offices.map(officeDto) }),
    ),
  );

/** Emplacements où ouvrir un bureau (étage compact : distance à l'origine, puis y, puis x). Route statique, avant `[officeId]`. */
export const listFreeSlots = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async () =>
    respond(await deps.listFreeSlots.execute(), (slots) =>
      jsonResponse(200, { slots: slots.map(slotDto) }),
    ),
  );

export const createOffice = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async () => {
    const body = await validateBody(request, officeCreateSchema);
    if (!body.ok) return body.response;
    return respond(await deps.openOffice.execute(body.value), (office) =>
      created(`/api/offices/${office.id}`, { office: officeDto(office) }),
    );
  });

export const getOffice = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { officeId: string },
) =>
  handle(request, deps, async () => {
    const id = pathId(params.officeId);
    if (!id.ok) return id.response;
    return respond(await deps.getOffice.execute(id.value), (office) =>
      jsonResponse(200, { office: officeDto(office) }),
    );
  });

export const updateOffice = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { officeId: string },
) =>
  handle(request, deps, async () => {
    const id = pathId(params.officeId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, officeUpdateSchema);
    if (!body.ok) return body.response;
    return respond(await deps.updateOffice.execute(id.value, body.value), (office) =>
      jsonResponse(200, { office: officeDto(office) }),
    );
  });

export const deleteOffice = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { officeId: string },
) =>
  handle(request, deps, async () => {
    const id = pathId(params.officeId);
    if (!id.ok) return id.response;
    return respond(await deps.closeOffice.execute(id.value), noContent);
  });

// --- Catalogue personnel -------------------------------------------------------------------------

export const listCatalogue = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async () =>
    respond(await deps.listCatalogue.execute(), (profiles) =>
      jsonResponse(200, { profiles: profiles.map(profileDto) }),
    ),
  );

export const createCustomProfile = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async () => {
    const body = await validateBody(request, customProfileCreateSchema);
    if (!body.ok) return body.response;
    // Le schéma ne vérifie que la forme : le domaine refuse une capacité ou une rapidité inconnue.
    const result = await deps.createCustomProfile.execute(body.value as CustomProfileDraft);
    return respond(result, (profile) =>
      created(`/api/catalogue/${profile.id}`, {
        profile: profileDto(customProfileToRecruitment(profile)),
      }),
    );
  });

// --- Agents --------------------------------------------------------------------------------------

export const listAgents = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async () => {
    const query = validateQuery(request, agentsQuerySchema);
    if (!query.ok) return query.response;
    const { officeId } = query.value;
    const filter =
      officeId === undefined ? undefined : { officeId: officeId === "none" ? null : officeId };
    return respond(await deps.listAgents.execute(filter), (agents) =>
      jsonResponse(200, { agents: agents.map(agentDto) }),
    );
  });

export const createAgent = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async () => {
    const body = await validateBody(request, agentCreateSchema);
    if (!body.ok) return body.response;
    return respond(await deps.hireAgent.execute(body.value), (agent) =>
      created(`/api/agents/${agent.id}`, { agent: agentDto(agent) }),
    );
  });

export const getAgent = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { agentId: string },
) =>
  handle(request, deps, async () => {
    const id = pathId(params.agentId);
    if (!id.ok) return id.response;
    return respond(await deps.getAgent.execute(id.value), (agent) =>
      jsonResponse(200, { agent: agentDto(agent) }),
    );
  });

/**
 * Configuration et `officeId` (déplacement) passent par `ReviseAgent` : une seule transaction, donc
 * atomique (un déplacement refusé n'applique pas la configuration).
 */
export const updateAgent = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { agentId: string },
) =>
  handle(request, deps, async () => {
    const id = pathId(params.agentId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, agentUpdateSchema);
    if (!body.ok) return body.response;
    const { officeId, ...config } = body.value;
    const result = await deps.reviseAgent.execute(id.value, { changes: config, officeId });
    return respond(result, (agent) => jsonResponse(200, { agent: agentDto(agent) }));
  });

export const deleteAgent = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { agentId: string },
) =>
  handle(request, deps, async () => {
    const id = pathId(params.agentId);
    if (!id.ok) return id.response;
    return respond(await deps.dismissAgent.execute(id.value), noContent);
  });

// --- Tâches --------------------------------------------------------------------------------------

export const listTasks = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async () => {
    const query = validateQuery(request, tasksQuerySchema);
    if (!query.ok) return query.response;
    return respond(await deps.listTasks.execute(query.value), (page) =>
      jsonResponse(200, { tasks: page.tasks.map(taskDto), nextOffset: page.nextOffset }),
    );
  });

export const createTask = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async () => {
    const body = await validateBody(request, taskCreateSchema);
    if (!body.ok) return body.response;
    return respond(await deps.createTask.execute(body.value), (task) =>
      created(`/api/tasks/${task.id}`, { task: taskDto(task) }),
    );
  });

export const getTask = (request: Request, deps: OrganisationHttpDeps, params: { taskId: string }) =>
  handle(request, deps, async () => {
    const id = pathId(params.taskId);
    if (!id.ok) return id.response;
    return respond(await deps.getTask.execute(id.value), (task) =>
      jsonResponse(200, { task: taskDto(task) }),
    );
  });

/**
 * Titre et description, plus `agentId` (`null` = désaffecter) : `ReviseTask`, une seule transaction,
 * donc atomique (comme `updateAgent`).
 */
export const updateTask = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { taskId: string },
) =>
  handle(request, deps, async () => {
    const id = pathId(params.taskId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, taskUpdateSchema);
    if (!body.ok) return body.response;
    const { agentId, ...changes } = body.value;
    const result = await deps.reviseTask.execute(id.value, { changes, agentId });
    return respond(result, (task) => jsonResponse(200, { task: taskDto(task) }));
  });

export const deleteTask = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { taskId: string },
) =>
  handle(request, deps, async () => {
    const id = pathId(params.taskId);
    if (!id.ok) return id.response;
    return respond(await deps.deleteTask.execute(id.value), noContent);
  });

export const transitionTask = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { taskId: string },
) =>
  handle(request, deps, async () => {
    const id = pathId(params.taskId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, taskTransitionSchema);
    if (!body.ok) return body.response;
    const { action } = body.value;
    const feedback = body.value.action === "rework" ? body.value.feedback : undefined;
    return respond(await deps.changeTaskStatus.execute(id.value, action, feedback), (task) =>
      jsonResponse(200, { task: taskDto(task) }),
    );
  });

// --- Répartition et réconciliation (#56) ---------------------------------------------------------

/**
 * `POST /api/tasks/dispatch` : réserve au plus `capacity` tâches à envoyer au bridge (une par agent)
 * et renvoie leurs affectations au format de `task.assign`. Route statique, avant `[taskId]`.
 */
export const dispatchTasks = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async () => {
    const body = await validateBody(request, dispatchSchema);
    if (!body.ok) return body.response;
    return respond(await deps.claimTasksForDispatch.execute(body.value.capacity), (assignments) =>
      jsonResponse(200, { assignments: assignments.map(assignmentDto) }),
    );
  });

/**
 * `POST /api/tasks/reconcile` : le navigateur rapporte les sessions vivantes du bridge ; les tâches
 * en cours qui n'y figurent plus (délai de grâce passé) sont déclarées perdues.
 */
export const reconcileTasks = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async () => {
    const body = await validateBody(request, reconcileSchema);
    if (!body.ok) return body.response;
    return respond(await deps.reconcileRunningTasks.execute(body.value), ({ lost }) =>
      jsonResponse(200, { lost }),
    );
  });

// --- Journal d'activité ---------------------------------------------------------------------------

export const listActivity = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async () => {
    const query = validateQuery(request, activityQuerySchema);
    if (!query.ok) return query.response;
    const { limit, ...filters } = query.value;
    return respond(
      await deps.listActivity.execute({ ...filters, limit: limit ?? DEFAULT_ACTIVITY_LIMIT }),
      ({ entries, nextCursor }) =>
        jsonResponse(200, { entries: entries.map(activityDto), nextCursor }),
    );
  });

// --- Relais des événements du bridge ------------------------------------------------------------

/**
 * `POST /api/bridge-events` : un onglet relaie un `task.*` reçu du bridge. L'événement est appliqué
 * de façon idempotente (`applied` ou `ignored`) : deux onglets qui relaient le même événement ne
 * produisent qu'un changement et qu'une entrée de journal.
 */
export const relayBridgeEvent = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async () => {
    const raw = await readJsonBody(request);
    if (!raw.ok) return raw.response;
    const type = eventType(raw.value);
    if (type !== null && !RELAYED_EVENT_TYPES.has(type)) {
      return apiError(
        "invalid",
        "Seuls les événements task.started, task.completed, task.failed et task.rejected sont relayés.",
        "type",
      );
    }
    const event = validate(bridgeEventSchema, raw.value);
    if (!event.ok) return event.response;
    return respond(
      await deps.applyTaskLifecycleEvent.execute(toLifecycleEvent(event.value)),
      ({ outcome }) => jsonResponse(200, { outcome }),
    );
  });
