import { MAX_AGENT_WORKFLOW_INPUT_BYTES, type Id } from "@open-space/shared/domain";
import type { z } from "zod";
import type { CurrentUser } from "../../application/current-user";
import type { ResolvedCompany } from "../../application/resolve-company";
import { customProfileToRecruitment, type CustomProfileDraft } from "../../domain/custom-profile";
import type { OrganisationError } from "../../domain/errors";
import { COMPANY_TEMPLATES, EMPTY_TEMPLATE_ID } from "../../domain/company-template";
import type { Result } from "../../domain/result";
import { DEFAULT_MAX_LOOPS, type WorkflowDraft } from "../../domain/workflow";
import {
  activityDto,
  agentDto,
  agentGroupDto,
  assignmentDto,
  resumptionDto,
  breakRoomDto,
  ceoTeamDto,
  companyDto,
  companyTemplateDto,
  conversationDto,
  agentConversationDto,
  agentMessageDto,
  conversationMessageDto,
  deliverableDto,
  officeDto,
  profileDto,
  routineDto,
  routineHistoryEntryDto,
  slotDto,
  taskDto,
  toolDto,
  workflowDto,
  workflowRunDto,
} from "./dto";
import type { OrganisationHttpDeps, OrganisationUseCases } from "./deps";
import { apiError, jsonResponse, organisationErrorResponse, rateLimitedResponse } from "./errors";
import { guardRequest } from "./guards";
import type { RateLimitClass } from "./rate-limit-policy";
import {
  RELAYED_EVENT_TYPES,
  bridgeEventSchema,
  eventType,
  toLifecycleEvent,
} from "./lifecycle-event";
import { readJsonBody } from "./read-json-body";
import { redactSecrets, requestSecrets } from "./redact";
import {
  DEFAULT_ACTIVITY_LIMIT,
  DEFAULT_ROUTINE_HISTORY_LIMIT,
  activityQuerySchema,
  agentCreateSchema,
  agentDuplicationSchema,
  agentGroupCreateSchema,
  agentGroupUpdateSchema,
  agentPermissionsSchema,
  alwaysAllowSchema,
  agentRestrictionSchema,
  agentUpdateSchema,
  breakRoomCreateSchema,
  companyTemplateApplySchema,
  companyUpdateSchema,
  connectorRegistryQuerySchema,
  customProfileCreateSchema,
  deliverablesQuerySchema,
  agentsQuerySchema,
  ceoAssignmentSchema,
  ceoReplySchema,
  agentChatMessageSchema,
  agentChatReplySchema,
  agentConversationNewSchema,
  conversationMessageSchema,
  conversationNewSchema,
  conversationQuerySchema,
  conversationReadSchema,
  proposalAcceptSchema,
  proposalDeclineSchema,
  dispatchSchema,
  officeCreateSchema,
  officeGuidelineSchema,
  officeUpdateSchema,
  parseId,
  parseToolId,
  parseWorkflowId,
  reconcileSchema,
  resumeSchema,
  routineCreateSchema,
  routineHistoryQuerySchema,
  routineRunSchema,
  routineUpdateSchema,
  agentActionRequestSchema,
  taskCreateSchema,
  taskAnswerSchema,
  taskTransitionSchema,
  taskUpdateSchema,
  tasksQuerySchema,
  toolAccessSchema,
  toolCreateSchema,
  workflowCreateSchema,
  workflowDuplicateSchema,
  workflowRunCommandSchema,
  workflowRunStartSchema,
  workflowUpdateSchema,
} from "./schemas";

// Un handler = `(request, deps, params?) => Promise<Response>`, testable sans Next : les route
// handlers de `src/app/api` ne font que les appeler. Chacun applique la garde d'accès, valide la
// forme (zod), appelle un cas d'usage puis traduit le résultat (DTO ou erreur HTTP).

type Outcome<T> = { ok: true; value: T } | { ok: false; response: Response };

/** Ce que `handle` établit avant d'appeler un handler : l'utilisateur et son entreprise. */
interface Session {
  readonly user: CurrentUser;
  readonly resolved: ResolvedCompany;
}

/**
 * Enveloppe commune : garde d'accès, puis identité (sans session : 401 avant toute lecture ou
 * validation), limitation du nombre de requêtes de l'utilisateur (429 + `Retry-After`, avant tout
 * accès aux données), résolution de l'entreprise, et cas d'usage liés à CETTE entreprise.
 * `rateLimit` choisit la classe de limite (`standard` par défaut). Les erreurs imprévues deviennent
 * un 500 générique (journalisées).
 */
export async function handle(
  request: Request,
  deps: OrganisationHttpDeps,
  run: (cases: OrganisationUseCases, session: Session) => Promise<Response>,
  rateLimit: RateLimitClass = "standard",
): Promise<Response> {
  const refused = guardRequest(request, deps.guard);
  if (refused) return refused;
  try {
    const user = await deps.currentUser.current();
    if (user) {
      const decision = await deps.rateLimiter.hit(
        `${rateLimit}:${user.userId}`,
        deps.rateLimits[rateLimit],
      );
      if (!decision.allowed) return rateLimitedResponse(decision.retryAfterSeconds);
    }
    const resolved = await deps.resolveCompany.execute(user);
    if (!resolved.ok) return organisationErrorResponse(resolved.error);
    // `user` n'est pas nul ici : `resolveCompany` refuse l'absence de session.
    return await run(deps.forCompany(resolved.value.company.id), {
      user: user as CurrentUser,
      resolved: resolved.value,
    });
  } catch (error) {
    // Un seul texte, masqué : ni objet d'erreur (trace), ni requête, ni en-têtes.
    const detail = error instanceof Error ? error.message : String(error);
    console.error(
      "[organisation] erreur interne :",
      redactSecrets(detail, [...requestSecrets(request), ...deps.secrets]),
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
  maxBytes?: number,
): Promise<Outcome<z.output<S>>> {
  const body = await readJsonBody(request, maxBytes);
  return body.ok ? validate(schema, body.value) : body;
}

const validateQuery = <S extends z.ZodType>(request: Request, schema: S) =>
  validate(schema, Object.fromEntries(new URL(request.url).searchParams));

/** Un identifiant de chemin qui n'est pas un UUID ne peut pas exister : 404. */
const pathId = (value: string): Outcome<Id> => {
  const id = parseId(value);
  return id ? { ok: true, value: id } : { ok: false, response: notFound() };
};

/** Identifiant d'un outil : un slug, sinon 404. */
const toolPathId = (value: string): Outcome<string> => {
  const id = parseToolId(value);
  return id ? { ok: true, value: id } : { ok: false, response: notFound() };
};

/** Identifiant d'un workflow : UUID de l'entreprise ou identifiant d'un workflow par défaut. */
const workflowPathId = (value: string): Outcome<Id> => {
  const id = parseWorkflowId(value);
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

/**
 * 204 d'un congé ou d'une fermeture : l'en-tête `X-Routines-Deleted` dit combien de routines sont
 * parties avec l'agent ou le bureau (#122), pour que l'interface puisse le signaler.
 */
const noContentWithRoutines = ({ routinesDeleted }: { routinesDeleted: number }) =>
  new Response(null, {
    status: 204,
    headers: { "Cache-Control": "no-store", "X-Routines-Deleted": String(routinesDeleted) },
  });

// --- Entreprise (#76) ----------------------------------------------------------------------------

/**
 * `GET /api/company` : l'entreprise de l'utilisateur courant (créée à la première connexion, ou
 * héritée des données d'avant les comptes). `outcome` dit comment elle a été obtenue par CETTE
 * requête (`existing`, `created`, `claimed_legacy`) ; `claimedLegacy` en est le raccourci booléen.
 */
export const getCompany = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (_cases, { resolved }) =>
    jsonResponse(200, {
      company: companyDto(resolved.company),
      outcome: resolved.outcome,
      claimedLegacy: resolved.outcome === "claimed_legacy",
    }),
  );

/**
 * `PATCH /api/company` : renomme l'entreprise courante (`name`) et/ou règle « Laisser le CEO
 * confier directement » (`ceoAutoAssign`, #88) et/ou le nombre maximal d'agents au travail
 * (`maxConcurrentAgents`, #409), au moins un champ. Le propriétaire est celui de la session ; tout ou
 * rien.
 */
export const updateCompany = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (_cases, { user, resolved }) => {
    const body = await validateBody(request, companyUpdateSchema);
    if (!body.ok) return body.response;
    const updated = await deps.updateCompany.execute(user, resolved.company.id, body.value);
    return respond(updated, (company) => jsonResponse(200, { company: companyDto(company) }));
  });

/** `GET /api/company-templates` : les modèles proposés (hors « Entreprise vide », choix de l'écran). */
export const listCompanyTemplates = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async () =>
    jsonResponse(200, {
      templates: COMPANY_TEMPLATES.filter((t) => t.id !== EMPTY_TEMPLATE_ID).map(
        companyTemplateDto,
      ),
    }),
  );

/**
 * `POST /api/company/template` : crée les bureaux et agents d'un modèle, tout ou rien (409
 * `company_not_empty` si l'entreprise a déjà un bureau, 422 si un projet manque).
 */
export const applyCompanyTemplate = (request: Request, deps: OrganisationHttpDeps) =>
  handle(
    request,
    deps,
    async (cases) => {
      const body = await validateBody(request, companyTemplateApplySchema);
      if (!body.ok) return body.response;
      return respond(await cases.applyCompanyTemplate.execute(body.value), (applied) =>
        jsonResponse(201, { offices: applied.offices, agents: applied.agents }),
      );
    },
    "creation",
  );

// --- Outils de l'entreprise (#116) ----------------------------------------------------------------

/** `GET /api/company/tools` : les outils de l'entreprise (connecteurs, plugins, navigateur), sans secret. */
export const listCompanyTools = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) =>
    respond(await cases.listCompanyTools.execute(), (tools) =>
      jsonResponse(200, { tools: tools.map(toolDto) }),
    ),
  );

/**
 * `POST /api/company/tools` : ajoute un outil (201). 400 si le corps porte un champ en trop (aucun
 * champ secret n'existe), 422 si une règle est violée (URL avec identifiants, commande avec jeton…),
 * 409 si l'identifiant existe déjà.
 */
export const addCompanyTool = (request: Request, deps: OrganisationHttpDeps) =>
  handle(
    request,
    deps,
    async (cases) => {
      const body = await validateBody(request, toolCreateSchema);
      if (!body.ok) return body.response;
      return respond(await cases.addCompanyTool.execute(body.value), (tool) =>
        created(`/api/company/tools/${tool.id}`, { tool: toolDto(tool) }),
      );
    },
    "creation",
  );

/** `DELETE /api/company/tools/:id` : retire l'outil, et de la sélection des bureaux et agents (204). */
export const removeCompanyTool = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { toolId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = toolPathId(params.toolId);
    if (!id.ok) return id.response;
    return respond(await cases.removeCompanyTool.execute(id.value), noContent);
  });

/**
 * `PUT /api/offices/:id/tools` `{ mode: "inherit" }` ou `{ mode: "explicit", toolIds }` : accès du
 * bureau. 422 si la sélection n'est pas incluse dans les outils de l'entreprise ; la réduire retire
 * les outils perdus des agents `explicit` du bureau.
 */
export const setOfficeToolAccess = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { officeId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.officeId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, toolAccessSchema);
    if (!body.ok) return body.response;
    return respond(await cases.setOfficeToolAccess.execute(id.value, body.value), (office) =>
      jsonResponse(200, { office: officeDto(office) }),
    );
  });

/** `PUT /api/agents/:id/tools` : accès de l'agent ; 422 si la sélection n'est pas incluse dans celle de son bureau. */
export const setAgentToolAccess = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { agentId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.agentId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, toolAccessSchema);
    if (!body.ok) return body.response;
    return respond(await cases.setAgentToolAccess.execute(id.value, body.value), (agent) =>
      jsonResponse(200, { agent: agentDto(agent) }),
    );
  });

/** `GET /api/agents/:id/tools/effective` : entreprise ∩ bureau ∩ agent (aucun pour le CEO). */
export const getEffectiveTools = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { agentId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.agentId);
    if (!id.ok) return id.response;
    return respond(await cases.getEffectiveTools.execute(id.value), (tools) =>
      jsonResponse(200, { tools: tools.map(toolDto) }),
    );
  });

// --- Bureaux -------------------------------------------------------------------------------------

export const listOffices = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) =>
    respond(await cases.listOffices.execute(), (offices) =>
      jsonResponse(200, { offices: offices.map(officeDto) }),
    ),
  );

/** Emplacements où ouvrir un bureau (étage compact : distance à l'origine, puis y, puis x). Route statique, avant `[officeId]`. */
export const listFreeSlots = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) =>
    respond(await cases.listFreeSlots.execute(), (slots) =>
      jsonResponse(200, { slots: slots.map(slotDto) }),
    ),
  );

// Salle de pause (#250) : une seule par entreprise, donc sans identifiant dans le chemin.

export const getBreakRoom = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) =>
    respond(await cases.getBreakRoom.execute(), (room) =>
      jsonResponse(200, { breakRoom: room && breakRoomDto(room) }),
    ),
  );

export const addBreakRoom = (request: Request, deps: OrganisationHttpDeps) =>
  handle(
    request,
    deps,
    async (cases) => {
      const body = await validateBody(request, breakRoomCreateSchema);
      if (!body.ok) return body.response;
      return respond(await cases.addBreakRoom.execute(body.value.slot), (room) =>
        created("/api/break-room", { breakRoom: breakRoomDto(room) }),
      );
    },
    "creation",
  );

export const removeBreakRoom = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) => respond(await cases.removeBreakRoom.execute(), noContent));

export const createOffice = (request: Request, deps: OrganisationHttpDeps) =>
  handle(
    request,
    deps,
    async (cases) => {
      const body = await validateBody(request, officeCreateSchema);
      if (!body.ok) return body.response;
      return respond(await cases.openOffice.execute(body.value), (office) =>
        created(`/api/offices/${office.id}`, { office: officeDto(office) }),
      );
    },
    "creation",
  );

export const getOffice = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { officeId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.officeId);
    if (!id.ok) return id.response;
    return respond(await cases.getOffice.execute(id.value), (office) =>
      jsonResponse(200, { office: officeDto(office) }),
    );
  });

export const updateOffice = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { officeId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.officeId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, officeUpdateSchema);
    if (!body.ok) return body.response;
    return respond(await cases.updateOffice.execute(id.value, body.value), (office) =>
      jsonResponse(200, { office: officeDto(office) }),
    );
  });

export const deleteOffice = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { officeId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.officeId);
    if (!id.ok) return id.response;
    return respond(await cases.closeOffice.execute(id.value), noContentWithRoutines);
  });

// --- Consignes de bureau (#445) ----------------------------------------------------------------

/** Identifiants du bureau et de la consigne d'un chemin ; illisibles : 404. */
function guidelineIds(params: {
  officeId: string;
  guidelineId: string;
}): Outcome<{ officeId: Id; guidelineId: Id }> {
  const office = pathId(params.officeId);
  if (!office.ok) return office;
  const guideline = pathId(params.guidelineId);
  if (!guideline.ok) return guideline;
  return { ok: true, value: { officeId: office.value, guidelineId: guideline.value } };
}

const officeResponse = (office: Parameters<typeof officeDto>[0]) =>
  jsonResponse(200, { office: officeDto(office) });

/** `POST /api/offices/:id/guidelines` : ajoute une consigne ; 201 avec le bureau à jour. */
export const addOfficeGuideline = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { officeId: string },
) =>
  handle(
    request,
    deps,
    async (cases) => {
      const id = pathId(params.officeId);
      if (!id.ok) return id.response;
      const body = await validateBody(request, officeGuidelineSchema);
      if (!body.ok) return body.response;
      return respond(await cases.addOfficeGuideline.execute(id.value, body.value.text), (office) =>
        created(`/api/offices/${office.id}`, { office: officeDto(office) }),
      );
    },
    "creation",
  );

export const reviseOfficeGuideline = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { officeId: string; guidelineId: string },
) =>
  handle(request, deps, async (cases) => {
    const ids = guidelineIds(params);
    if (!ids.ok) return ids.response;
    const body = await validateBody(request, officeGuidelineSchema);
    if (!body.ok) return body.response;
    const { officeId, guidelineId } = ids.value;
    return respond(
      await cases.reviseOfficeGuideline.execute(officeId, guidelineId, body.value.text),
      officeResponse,
    );
  });

export const removeOfficeGuideline = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { officeId: string; guidelineId: string },
) =>
  handle(request, deps, async (cases) => {
    const ids = guidelineIds(params);
    if (!ids.ok) return ids.response;
    const { officeId, guidelineId } = ids.value;
    return respond(
      await cases.removeOfficeGuideline.execute(officeId, guidelineId),
      officeResponse,
    );
  });

// --- Groupes d'agents (#413) ---------------------------------------------------------------------

/** `GET /api/groups` : les groupes de toute l'entreprise, lus en une fois par le navigateur (#414). */
export const listAllAgentGroups = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) =>
    respond(await cases.listAgentGroups.execute(null), (groups) =>
      jsonResponse(200, { groups: groups.map(agentGroupDto) }),
    ),
  );

/** `GET /api/offices/:id/groups` : les groupes du bureau, dans l'ordre de création. */
export const listAgentGroups = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { officeId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.officeId);
    if (!id.ok) return id.response;
    return respond(await cases.listAgentGroups.execute(id.value), (groups) =>
      jsonResponse(200, { groups: groups.map(agentGroupDto) }),
    );
  });

export const createAgentGroup = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { officeId: string },
) =>
  handle(
    request,
    deps,
    async (cases) => {
      const id = pathId(params.officeId);
      if (!id.ok) return id.response;
      const body = await validateBody(request, agentGroupCreateSchema);
      if (!body.ok) return body.response;
      return respond(await cases.createAgentGroup.execute(id.value, body.value), (group) =>
        created(`/api/groups/${group.id}`, { group: agentGroupDto(group) }),
      );
    },
    "creation",
  );

/** `PATCH /api/groups/:id` : `name` et / ou `memberIds` (la liste complète) ; tout ou rien. */
export const updateAgentGroup = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { groupId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.groupId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, agentGroupUpdateSchema);
    if (!body.ok) return body.response;
    return respond(await cases.updateAgentGroup.execute(id.value, body.value), (group) =>
      jsonResponse(200, { group: agentGroupDto(group) }),
    );
  });

export const deleteAgentGroup = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { groupId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.groupId);
    if (!id.ok) return id.response;
    return respond(await cases.deleteAgentGroup.execute(id.value), noContent);
  });

// --- Registre des connecteurs (#195) -------------------------------------------------------------

/**
 * `GET /api/connector-registry?q=…` : cherche un connecteur par son nom dans le registre officiel MCP
 * (appel sortant fait ici, jamais par le navigateur). Authentifiée, débit limité (`search`), requête
 * bornée (400 au-delà de 80 caractères ou si un paramètre est en trop). Répond toujours 200
 * `{ status: "ok", suggestions }` (liste vide si la requête est trop courte) ou `{ status: "unavailable" }`.
 */
export const searchConnectorRegistry = (request: Request, deps: OrganisationHttpDeps) =>
  handle(
    request,
    deps,
    async () => {
      const query = validateQuery(request, connectorRegistryQuerySchema);
      if (!query.ok) return query.response;
      return jsonResponse(200, await deps.searchConnectorRegistry.execute(query.value.q));
    },
    "search",
  );

// --- Catalogue personnel -------------------------------------------------------------------------

export const listCatalogue = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) =>
    respond(await cases.listCatalogue.execute(), (profiles) =>
      jsonResponse(200, { profiles: profiles.map(profileDto) }),
    ),
  );

export const createCustomProfile = (request: Request, deps: OrganisationHttpDeps) =>
  handle(
    request,
    deps,
    async (cases) => {
      const body = await validateBody(request, customProfileCreateSchema);
      if (!body.ok) return body.response;
      // Le schéma ne vérifie que la forme : le domaine refuse une capacité ou un modèle inconnu.
      const result = await cases.createCustomProfile.execute(body.value as CustomProfileDraft);
      return respond(result, (profile) =>
        created(`/api/catalogue/${profile.id}`, {
          profile: profileDto(customProfileToRecruitment(profile)),
        }),
      );
    },
    "creation",
  );

// --- Workflows (#71) -----------------------------------------------------------------------------

/** `GET /api/workflows` : les workflows par défaut (`origin: "builtin"`), puis ceux de l'entreprise. */
export const listWorkflows = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) =>
    respond(await cases.listWorkflows.execute(), (workflows) =>
      jsonResponse(200, { workflows: workflows.map(workflowDto) }),
    ),
  );

/** `POST /api/workflows` : crée un workflow personnel (422 si incohérent : suite inexistante…). */
export const createWorkflow = (request: Request, deps: OrganisationHttpDeps) =>
  handle(
    request,
    deps,
    async (cases) => {
      const body = await validateBody(request, workflowCreateSchema);
      if (!body.ok) return body.response;
      const draft = {
        ...body.value,
        description: body.value.description ?? "",
        maxLoops: body.value.maxLoops ?? DEFAULT_MAX_LOOPS,
      } satisfies WorkflowDraft;
      return respond(await cases.createWorkflow.execute(draft), (workflow) =>
        created(`/api/workflows/${workflow.id}`, { workflow: workflowDto(workflow) }),
      );
    },
    "creation",
  );

export const getWorkflow = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { workflowId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = workflowPathId(params.workflowId);
    if (!id.ok) return id.response;
    return respond(await cases.getWorkflow.execute(id.value), (workflow) =>
      jsonResponse(200, { workflow: workflowDto(workflow) }),
    );
  });

/** `PATCH /api/workflows/:id` : champs partiels, ensemble revalidé ; 409 pour un workflow par défaut. */
export const updateWorkflow = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { workflowId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = workflowPathId(params.workflowId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, workflowUpdateSchema);
    if (!body.ok) return body.response;
    return respond(await cases.updateWorkflow.execute(id.value, body.value), (workflow) =>
      jsonResponse(200, { workflow: workflowDto(workflow) }),
    );
  });

/** `DELETE /api/workflows/:id` : 204 ; 409 pour un workflow par défaut. */
export const deleteWorkflow = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { workflowId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = workflowPathId(params.workflowId);
    if (!id.ok) return id.response;
    return respond(await cases.deleteWorkflow.execute(id.value), noContent);
  });

/** `POST /api/workflows/:id/duplicate` : copie personnelle d'un workflow (par défaut ou non), `{ name? }`. */
export const duplicateWorkflow = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { workflowId: string },
) =>
  handle(
    request,
    deps,
    async (cases) => {
      const id = workflowPathId(params.workflowId);
      if (!id.ok) return id.response;
      const body = await validateBody(request, workflowDuplicateSchema);
      if (!body.ok) return body.response;
      return respond(await cases.duplicateWorkflow.execute(id.value, body.value.name), (workflow) =>
        created(`/api/workflows/${workflow.id}`, { workflow: workflowDto(workflow) }),
      );
    },
    "creation",
  );

// --- Agents --------------------------------------------------------------------------------------

export const listAgents = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) => {
    const query = validateQuery(request, agentsQuerySchema);
    if (!query.ok) return query.response;
    const { officeId } = query.value;
    const filter =
      officeId === undefined ? undefined : { officeId: officeId === "none" ? null : officeId };
    return respond(await cases.listAgents.execute(filter), (agents) =>
      jsonResponse(200, { agents: agents.map(agentDto) }),
    );
  });

export const createAgent = (request: Request, deps: OrganisationHttpDeps) =>
  handle(
    request,
    deps,
    async (cases) => {
      const body = await validateBody(request, agentCreateSchema);
      if (!body.ok) return body.response;
      const hire =
        "profileId" in body.value
          ? cases.hireProfile.execute(body.value)
          : cases.hireAgent.execute(body.value);
      return respond(await hire, (agent) =>
        created(`/api/agents/${agent.id}`, { agent: agentDto(agent) }),
      );
    },
    "creation",
  );

/** Copie un agent (#444) : même garde, même limite et même réponse que l'embauche. */
export const duplicateAgent = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { agentId: string },
) =>
  handle(
    request,
    deps,
    async (cases) => {
      const id = pathId(params.agentId);
      if (!id.ok) return id.response;
      const body = await validateBody(request, agentDuplicationSchema);
      if (!body.ok) return body.response;
      const copied = await cases.duplicateAgent.execute({ sourceId: id.value, ...body.value });
      return respond(copied, (agent) =>
        created(`/api/agents/${agent.id}`, { agent: agentDto(agent) }),
      );
    },
    "creation",
  );

export const getAgent = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { agentId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.agentId);
    if (!id.ok) return id.response;
    return respond(await cases.getAgent.execute(id.value), (agent) =>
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
  handle(request, deps, async (cases) => {
    const id = pathId(params.agentId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, agentUpdateSchema);
    if (!body.ok) return body.response;
    const { officeId, ...config } = body.value;
    const result = await cases.reviseAgent.execute(id.value, { changes: config, officeId });
    return respond(result, (agent) => jsonResponse(200, { agent: agentDto(agent) }));
  });

/**
 * `POST /api/agents/:id/restriction` `{ capabilities }` : restreint un agent d'avant #69 (sans liste
 * d'outils permis). 409 s'il est déjà restreint (ou est le CEO), 422 pour une capacité inconnue ou
 * en double. La restriction s'applique tout de suite.
 */
export const restrictAgent = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { agentId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.agentId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, agentRestrictionSchema);
    if (!body.ok) return body.response;
    return respond(await cases.restrictAgent.execute(id.value, body.value.capabilities), (agent) =>
      jsonResponse(200, { agent: agentDto(agent) }),
    );
  });

/**
 * `PUT /api/agents/:id/permissions` `{ levels: { read, edit, web, commands } }` : règle les droits d'un
 * agent restreint (`never` | `ask` | `auto` par capacité). 409 pour le CEO ou un agent non restreint,
 * 422 pour un niveau interdit (web automatique, tout sur « never »). Effet à la prochaine tâche.
 */
export const setAgentPermissions = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { agentId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.agentId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, agentPermissionsSchema);
    if (!body.ok) return body.response;
    return respond(
      await cases.setAgentPermissions.execute(id.value, body.value.levels, body.value.skillLevels),
      (agent) => jsonResponse(200, { agent: agentDto(agent) }),
    );
  });

/**
 * « Toujours autoriser » (#207) : `POST /api/agents/:id/permissions/always-allow` `{ tool, skill? }` passe en
 * « Automatique » le droit (capacité, connecteur ou skill, #209) de l'outil d'une demande de permission. 200
 * `{ agent, grant }` ; 404 agent inconnu ; 409 CEO ou capacité d'un agent non restreint ; 422 outil
 * non rattachable (web, capacité « Jamais », serveur hors connecteurs de l'entreprise).
 */
export const alwaysAllowTool = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { agentId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.agentId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, alwaysAllowSchema);
    if (!body.ok) return body.response;
    return respond(
      await cases.alwaysAllowTool.execute(id.value, body.value.tool, body.value.skill),
      (allowed) => jsonResponse(200, { agent: agentDto(allowed.agent), grant: allowed.grant }),
    );
  });

export const deleteAgent = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { agentId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.agentId);
    if (!id.ok) return id.response;
    return respond(await cases.dismissAgent.execute(id.value), noContentWithRoutines);
  });

// --- Tâches --------------------------------------------------------------------------------------

export const listTasks = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) => {
    const query = validateQuery(request, tasksQuerySchema);
    if (!query.ok) return query.response;
    return respond(await cases.listTasks.execute(query.value), (page) =>
      jsonResponse(200, { tasks: page.tasks.map(taskDto), nextOffset: page.nextOffset }),
    );
  });

export const createTask = (request: Request, deps: OrganisationHttpDeps) =>
  handle(
    request,
    deps,
    async (cases) => {
      const body = await validateBody(request, taskCreateSchema);
      if (!body.ok) return body.response;
      return respond(await cases.createTask.execute(body.value), (task) =>
        created(`/api/tasks/${task.id}`, { task: taskDto(task) }),
      );
    },
    "creation",
  );

/**
 * Marge de l'enveloppe de la demande (identifiants, `requestId`) au-dessus de l'entrée brute de
 * `create_workflow`, que le bridge plafonne à `MAX_AGENT_WORKFLOW_INPUT_BYTES`.
 */
const AGENT_ACTION_ENVELOPE_BYTES = 4 * 1024;

/**
 * `POST /api/tasks/from-agent` (#212, #213) : la demande `agent.action` d'un agent, relayée par un onglet
 * connecté au bridge : créer une tâche (éventuellement lancée dans un workflow), créer un workflow,
 * lancer un workflow sur une tâche. Renvoie toujours un `AgentActionOutcome` en 200, que l'action ait
 * réussi (`done`) ou que le serveur refuse (`refused` + code) : un refus est une issue à rendre au
 * modèle, pas une erreur HTTP. 400 corps invalide, 401 sans session. Idempotent par `requestId`.
 */
export const performAgentAction = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) => {
    const body = await validateBody(
      request,
      agentActionRequestSchema,
      MAX_AGENT_WORKFLOW_INPUT_BYTES + AGENT_ACTION_ENVELOPE_BYTES,
    );
    if (!body.ok) return body.response;
    const { action, ...rest } = body.value;
    switch (action.kind) {
      case "create_task":
        return jsonResponse(200, await cases.createTaskFromAgent.execute({ ...rest, action }));
      case "create_workflow":
        return jsonResponse(200, await cases.createWorkflowFromAgent.execute({ ...rest, action }));
      case "start_workflow":
        return jsonResponse(200, await cases.startWorkflowFromAgent.execute({ ...rest, action }));
    }
  });

export const getTask = (request: Request, deps: OrganisationHttpDeps, params: { taskId: string }) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.taskId);
    if (!id.ok) return id.response;
    return respond(await cases.getTask.execute(id.value), (task) =>
      jsonResponse(200, { task: taskDto(task) }),
    );
  });

/**
 * Titre et description, plus `agentId` (`null` = désaffecter) ou `groupId` (#415) : `ReviseTask`, une seule transaction,
 * donc atomique (comme `updateAgent`).
 */
export const updateTask = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { taskId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.taskId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, taskUpdateSchema);
    if (!body.ok) return body.response;
    const { agentId, groupId, ...changes } = body.value;
    const result = await cases.reviseTask.execute(id.value, { changes, agentId, groupId });
    return respond(result, (task) => jsonResponse(200, { task: taskDto(task) }));
  });

export const deleteTask = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { taskId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.taskId);
    if (!id.ok) return id.response;
    return respond(await cases.deleteTask.execute(id.value), noContent);
  });

export const transitionTask = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { taskId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.taskId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, taskTransitionSchema);
    if (!body.ok) return body.response;
    const { action } = body.value;
    const feedback = body.value.action === "rework" ? body.value.feedback : undefined;
    return respond(await cases.changeTaskStatus.execute(id.value, action, feedback), (task) =>
      jsonResponse(200, { task: taskDto(task) }),
    );
  });

/**
 * `POST /api/tasks/:id/answer` `{ attemptId, answer }` : répond à la question de l'agent (#260). 409
 * `question_not_pending` si elle a déjà sa réponse (autre onglet) ou si l'agent en a posé une autre.
 */
export const answerTaskQuestion = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { taskId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.taskId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, taskAnswerSchema);
    if (!body.ok) return body.response;
    return respond(await cases.answerTaskQuestion.execute(id.value, body.value), (task) =>
      jsonResponse(200, { task: taskDto(task) }),
    );
  });

/**
 * `POST /api/tasks/:id/resume` `{ capacity }` : reprend une tâche en pause (#423) et renvoie la
 * configuration actuelle de son agent, pour `task.resume`. 409 `task_not_paused`, ou `no_free_seat` si
 * toutes les places sont prises (la tâche reste en pause).
 */
export const resumePausedTask = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { taskId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.taskId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, resumeSchema);
    if (!body.ok) return body.response;
    return respond(
      await cases.resumePausedTask.execute(id.value, body.value.capacity),
      (resumption) => jsonResponse(200, { resumption: resumptionDto(resumption) }),
    );
  });

/** `GET /api/tasks/pending-questions` : questions en attente, la plus ancienne d'abord (#262). */
export const listPendingQuestions = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) =>
    respond(await cases.listPendingQuestions.execute(), (questions) =>
      jsonResponse(200, { questions }),
    ),
  );

// --- Exécution d'un workflow sur une tâche (#73) ---------------------------------------------------

/**
 * `POST /api/tasks/:id/workflow` `{ workflowId }` : confie la tâche à un workflow (201, l'exécution).
 * L'affectation se déduit des étapes. 409 si elle a déjà un workflow actif, n'est pas lançable ou si le
 * workflow est un workflow par défaut ; 422 si l'agent d'une étape est renvoyé, sans bureau ou à choisir.
 */
export const startWorkflowRun = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { taskId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.taskId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, workflowRunStartSchema);
    if (!body.ok) return body.response;
    return respond(await cases.startWorkflowRun.execute(id.value, body.value), (run) =>
      created(`/api/tasks/${id.value}/workflow`, { run: workflowRunDto(run) }),
    );
  });

/** `GET /api/tasks/:id/workflow` : l'exécution active de la tâche, à défaut la dernière (404 sinon). */
export const getWorkflowRun = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { taskId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.taskId);
    if (!id.ok) return id.response;
    return respond(await cases.getWorkflowRun.execute(id.value), ({ run, current }) =>
      jsonResponse(200, { run: workflowRunDto(run, current) }),
    );
  });

/** `POST /api/tasks/:id/workflow/retry` : « Relancer l'étape » d'un workflow en pause (409 sinon). */
export const retryWorkflowRun = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { taskId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.taskId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, workflowRunCommandSchema);
    if (!body.ok) return body.response;
    return respond(await cases.retryWorkflowRun.execute(id.value), (run) =>
      jsonResponse(200, { run: workflowRunDto(run) }),
    );
  });

/** `POST /api/tasks/:id/workflow/stop` : « Arrêter le workflow » (tâche « À valider » ; 409 si une étape tourne). */
export const stopWorkflowRun = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { taskId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.taskId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, workflowRunCommandSchema);
    if (!body.ok) return body.response;
    return respond(await cases.stopWorkflowRun.execute(id.value), (run) =>
      jsonResponse(200, { run: workflowRunDto(run) }),
    );
  });

// --- Répartition par le CEO (#88) ---------------------------------------------------------------

/**
 * `POST /api/tasks/:id/ceo-assignment` : applique la décision du CEO `{ agentId, reason,
 * reformulatedPrompt? }` : la tâche passe dans le bureau de l'agent et lui est attribuée. Idempotent.
 */
export const assignTaskFromCeo = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { taskId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.taskId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, ceoAssignmentSchema);
    if (!body.ok) return body.response;
    return respond(
      await cases.assignTaskFromCeo.execute(id.value, { kind: "assign", ...body.value }),
      (task) => jsonResponse(200, { task: taskDto(task) }),
    );
  });

/** `GET /api/ceo/team` : l'équipe au format `ceo.decide.team` (sans le CEO ni les agents sans bureau). */
export const getCeoTeam = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) =>
    respond(await cases.listCeoTeam.execute(), (team) =>
      jsonResponse(200, { team: ceoTeamDto(team) }),
    ),
  );

// --- Routines (#122) -------------------------------------------------------------------------------

/** `GET /api/routines` : les routines de l'entreprise, avec prochaines exécutions et dernier résultat. */
export const listRoutines = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) =>
    respond(await cases.listRoutines.execute(), (views) =>
      jsonResponse(200, { routines: views.map(routineDto) }),
    ),
  );

/**
 * `POST /api/routines` : crée une routine (422 : planning, fuseau ou dates invalides, cron plus
 * fréquent que toutes les 15 minutes, agent ou workflow introuvable).
 */
export const createRoutine = (request: Request, deps: OrganisationHttpDeps) =>
  handle(
    request,
    deps,
    async (cases) => {
      const body = await validateBody(request, routineCreateSchema);
      if (!body.ok) return body.response;
      const result = await cases.createRoutine.execute(body.value);
      if (!result.ok) return organisationErrorResponse(result.error);
      return respond(await cases.getRoutine.execute(result.value.id), (view) =>
        created(`/api/routines/${view.routine.id}`, { routine: routineDto(view) }),
      );
    },
    "creation",
  );

export const getRoutine = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { routineId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.routineId);
    if (!id.ok) return id.response;
    return respond(await cases.getRoutine.execute(id.value), (view) =>
      jsonResponse(200, { routine: routineDto(view) }),
    );
  });

/** `PATCH /api/routines/:id` : champs partiels, ensemble revalidé ; `status` met en pause ou reprend. */
export const updateRoutine = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { routineId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.routineId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, routineUpdateSchema);
    if (!body.ok) return body.response;
    const result = await cases.reviseRoutine.execute(id.value, body.value);
    if (!result.ok) return organisationErrorResponse(result.error);
    return respond(await cases.getRoutine.execute(id.value), (view) =>
      jsonResponse(200, { routine: routineDto(view) }),
    );
  });

/** `DELETE /api/routines/:id` : 204 ; ses tâches restent, détachées. */
export const deleteRoutine = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { routineId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.routineId);
    if (!id.ok) return id.response;
    return respond(await cases.deleteRoutine.execute(id.value), noContent);
  });

/**
 * `POST /api/routines/:id/run` `{}` : « Lancer une fois pour essayer » ; 201 avec la tâche créée
 * (liée à la routine, `routine.manual: true`). 422 si le destinataire n'est plus disponible.
 */
export const runRoutine = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { routineId: string },
) =>
  handle(
    request,
    deps,
    async (cases) => {
      const id = pathId(params.routineId);
      if (!id.ok) return id.response;
      const body = await validateBody(request, routineRunSchema);
      if (!body.ok) return body.response;
      return respond(await cases.runRoutineNow.execute(id.value), (task) =>
        created(`/api/tasks/${task.id}`, { task: taskDto(task) }),
      );
    },
    "creation",
  );

/**
 * `GET /api/routines/:id/history?limit=` : exécutions (tâches liées) et échéances sautées, la plus
 * récente échéance d'abord (20 par défaut, 100 au plus).
 */
export const getRoutineHistory = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { routineId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.routineId);
    if (!id.ok) return id.response;
    const query = validateQuery(request, routineHistoryQuerySchema);
    if (!query.ok) return query.response;
    return respond(
      await cases.getRoutineHistory.execute(
        id.value,
        query.value.limit ?? DEFAULT_ROUTINE_HISTORY_LIMIT,
      ),
      (entries) => jsonResponse(200, { entries: entries.map(routineHistoryEntryDto) }),
    );
  });

// --- Discussion avec le CEO (#126) ---------------------------------------------------------------

/**
 * `GET /api/conversation?limit=&before=` : l'historique de la conversation ouverte, du plus récent au
 * plus ancien (30 par page, 100 au plus) ; `nextBefore` s'ajoute en `before` pour la page suivante
 * (`null` : fin). `unreadCount` : réponses du CEO pas encore vues (badge). Sans conversation : page vide.
 */
export const getConversation = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) => {
    const query = validateQuery(request, conversationQuerySchema);
    if (!query.ok) return query.response;
    return respond(await cases.listConversationMessages.execute(query.value), (page) =>
      jsonResponse(200, {
        conversation: page.conversation && conversationDto(page.conversation),
        messages: page.messages.map(conversationMessageDto),
        nextBefore: page.nextBefore,
        unreadCount: page.unreadCount,
      }),
    );
  });

/**
 * `GET /api/conversation/context` : ce qu'on envoie au CEO à chaque message, le résumé des anciens
 * messages et les 10 derniers (du plus ancien au plus récent), plus l'identifiant de la conversation.
 */
export const getConversationContext = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) =>
    respond(await cases.getConversationContext.execute(), (context) =>
      jsonResponse(200, {
        conversationId: context.conversationId,
        summary: context.summary,
        messages: context.messages.map(conversationMessageDto),
      }),
    ),
  );

/**
 * `POST /api/conversation/messages` `{ content }` : enregistre le message de l'utilisateur (la
 * conversation s'ouvre au premier). 201 avec le message et la conversation ; 422 : vide ou trop long.
 */
export const sendConversationMessage = (request: Request, deps: OrganisationHttpDeps) =>
  handle(
    request,
    deps,
    async (cases) => {
      const body = await validateBody(request, conversationMessageSchema);
      if (!body.ok) return body.response;
      return respond(
        await cases.recordUserMessage.execute(body.value),
        ({ conversation, message }) =>
          created(`/api/conversation/messages/${message.id}`, {
            conversation: conversationDto(conversation),
            message: conversationMessageDto(message),
          }),
      );
    },
    "creation",
  );

/**
 * `POST /api/conversation/ceo-replies` `{ conversationId, requestId, content, proposal? }` : enregistre
 * la réponse du CEO (texte final) et sa proposition de tâche, qui ne crée rien. Idempotent par
 * `requestId`. `content` peut être vide si la réponse porte une proposition. Une proposition devenue
 * invalide (bureau ou agent introuvable, agent hors du bureau) est retirée sans perdre le texte :
 * `proposalDropped`. 404 : conversation inconnue ; 409 `conversation_closed` : l'utilisateur en a
 * ouvert une autre entre-temps ; 422 : texte vide sans proposition.
 */
export const recordCeoReply = (request: Request, deps: OrganisationHttpDeps) =>
  handle(
    request,
    deps,
    async (cases) => {
      const body = await validateBody(request, ceoReplySchema);
      if (!body.ok) return body.response;
      return respond(
        await cases.recordCeoReply.execute(body.value),
        ({ conversation, message, proposalDropped }) =>
          created(`/api/conversation/messages/${message.id}`, {
            conversation: conversationDto(conversation),
            message: conversationMessageDto(message),
            proposalDropped,
          }),
      );
    },
    "creation",
  );

/** `POST /api/conversation/new` `{}` : « Nouvelle conversation » ; l'ancienne est conservée, terminée. */
export const startNewConversation = (request: Request, deps: OrganisationHttpDeps) =>
  handle(
    request,
    deps,
    async (cases) => {
      const body = await validateBody(request, conversationNewSchema);
      if (!body.ok) return body.response;
      return respond(await cases.startNewConversation.execute(), (conversation) =>
        created("/api/conversation", { conversation: conversationDto(conversation) }),
      );
    },
    "creation",
  );

/**
 * `POST /api/conversation/read` `{ upToSeq? }` : l'utilisateur a vu les messages (jusqu'à `upToSeq`, ou
 * tous). Renvoie le nombre de réponses encore non lues.
 */
export const markConversationRead = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) => {
    const body = await validateBody(request, conversationReadSchema);
    if (!body.ok) return body.response;
    return respond(await cases.markConversationRead.execute(body.value), (read) =>
      jsonResponse(200, { unreadCount: read.unreadCount }),
    );
  });

/**
 * `POST /api/conversation/messages/:id/accept` `{ title?, description?, officeId?, agentId? }` :
 * « Créer la tâche » (les champs corrigent la proposition : « Modifier »). Crée la tâche par le cas
 * d'usage de création, 200 avec le message (proposition acceptée) et la tâche. Pour une proposition
 * de routine : 200 `{ message, routine }` ; de recrutement : 200 `{ message, agent }`, 409 si le bureau
 * est plein ou le profil déjà embauché. Les corrections y sont refusées (422). Idempotent : une
 * proposition déjà acceptée renvoie la même tâche (ou routine), sans en créer une seconde. 409
 * `proposal_decided` : déjà refusée ; 422 : correction invalide ou agent introuvable (la proposition
 * reste en attente).
 */
export const acceptTaskProposal = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { messageId: string },
) =>
  handle(
    request,
    deps,
    async (cases) => {
      const id = pathId(params.messageId);
      if (!id.ok) return id.response;
      const body = await validateBody(request, proposalAcceptSchema);
      if (!body.ok) return body.response;
      return respond(
        await cases.acceptMessageProposal.execute({ messageId: id.value, overrides: body.value }),
        (accepted) => {
          const message = conversationMessageDto(accepted.message);
          if ("agent" in accepted) {
            return jsonResponse(200, {
              message,
              agent: accepted.agent && agentDto(accepted.agent),
            });
          }
          return jsonResponse(
            200,
            "routine" in accepted
              ? { message, routine: accepted.routine && routineDto(accepted.routine) }
              : { message, task: accepted.task && taskDto(accepted.task) },
          );
        },
      );
    },
    "creation",
  );

/** `POST /api/conversation/messages/:id/decline` `{}` : « Non merci » ou « Refuser » (rien n'est créé). Idempotent ; 409 si déjà acceptée. */
export const declineTaskProposal = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: { messageId: string },
) =>
  handle(request, deps, async (cases) => {
    const id = pathId(params.messageId);
    if (!id.ok) return id.response;
    const body = await validateBody(request, proposalDeclineSchema);
    if (!body.ok) return body.response;
    return respond(await cases.declineTaskProposal.execute({ messageId: id.value }), (message) =>
      jsonResponse(200, { message: conversationMessageDto(message) }),
    );
  });

// --- Répartition et réconciliation (#56) ---------------------------------------------------------

/**
 * `POST /api/tasks/dispatch` : réserve au plus `capacity` tâches à envoyer au bridge (une par agent)
 * et renvoie leurs affectations au format de `task.assign`. `alive` (facultatif) : sessions vivantes,
 * pour libérer les étapes réservées jamais démarrées. Route statique, avant `[taskId]`.
 */
export const dispatchTasks = (request: Request, deps: OrganisationHttpDeps) =>
  handle(
    request,
    deps,
    async (cases) => {
      const body = await validateBody(request, dispatchSchema);
      if (!body.ok) return body.response;
      return respond(
        await cases.claimTasksForDispatch.execute(body.value.capacity, body.value.alive),
        (assignments) => jsonResponse(200, { assignments: assignments.map(assignmentDto) }),
      );
    },
    "polling",
  );

/**
 * `POST /api/tasks/reconcile` : le navigateur rapporte les sessions vivantes du bridge ; les tâches
 * en cours qui n'y figurent plus (délai de grâce passé) sont déclarées perdues.
 */
export const reconcileTasks = (request: Request, deps: OrganisationHttpDeps) =>
  handle(
    request,
    deps,
    async (cases) => {
      const body = await validateBody(request, reconcileSchema);
      if (!body.ok) return body.response;
      return respond(await cases.reconcileRunningTasks.execute(body.value), ({ lost }) =>
        jsonResponse(200, { lost }),
      );
    },
    "polling",
  );

// --- Journal d'activité ---------------------------------------------------------------------------

export const listActivity = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) => {
    const query = validateQuery(request, activityQuerySchema);
    if (!query.ok) return query.response;
    const { limit, ...filters } = query.value;
    return respond(
      await cases.listActivity.execute({ ...filters, limit: limit ?? DEFAULT_ACTIVITY_LIMIT }),
      ({ entries, nextCursor }) =>
        jsonResponse(200, { entries: entries.map(activityDto), nextCursor }),
    );
  });

// --- Livrables (#124) ----------------------------------------------------------------------------

/**
 * `GET /api/deliverables` : galerie, fiche d'un agent et résultat d'une tâche. Métadonnées seulement,
 * de l'entreprise de l'utilisateur, du plus récent au plus ancien, paginées (`nextOffset`) ; le
 * contenu des fichiers se lit sur l'ordinateur, par le bridge, jamais ici.
 */
export const listDeliverables = (request: Request, deps: OrganisationHttpDeps) =>
  handle(request, deps, async (cases) => {
    const query = validateQuery(request, deliverablesQuerySchema);
    if (!query.ok) return query.response;
    return respond(await cases.listDeliverables.execute(query.value), (page) =>
      jsonResponse(200, {
        deliverables: page.deliverables.map(deliverableDto),
        nextOffset: page.nextOffset,
      }),
    );
  });

// --- Relais des événements du bridge ------------------------------------------------------------

/**
 * `POST /api/bridge-events` : un onglet relaie un `task.*` reçu du bridge. L'événement est appliqué
 * de façon idempotente (`applied` ou `ignored`) : deux onglets qui relaient le même événement ne
 * produisent qu'un changement et qu'une entrée de journal.
 */
export const relayBridgeEvent = (request: Request, deps: OrganisationHttpDeps) =>
  handle(
    request,
    deps,
    async (cases) => {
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
        await cases.applyTaskLifecycleEvent.execute(toLifecycleEvent(event.value)),
        ({ outcome }) => jsonResponse(200, { outcome }),
      );
    },
    "polling",
  );

// --- Discussion avec un agent (#403) --------------------------------------------------------------

type AgentParams = { agentId: string };
type PastConversationParams = AgentParams & { conversationId: string };

/** Messages de la conversation ouverte d'un agent ou, avec son identifiant, d'une ancienne. */
const agentConversationPage =
  (request: Request, params: AgentParams & { conversationId?: string }) =>
  async (cases: OrganisationUseCases) => {
    const agent = pathId(params.agentId);
    if (!agent.ok) return agent.response;
    const conversation = params.conversationId === undefined ? null : pathId(params.conversationId);
    if (conversation && !conversation.ok) return conversation.response;
    const query = validateQuery(request, conversationQuerySchema);
    if (!query.ok) return query.response;
    return respond(
      await cases.getAgentConversation.execute({
        ...query.value,
        agentId: agent.value,
        ...(conversation ? { conversationId: conversation.value } : {}),
      }),
      (page) =>
        jsonResponse(200, {
          conversation: page.conversation && agentConversationDto(page.conversation),
          messages: page.messages.map(agentMessageDto),
          nextBefore: page.nextBefore,
        }),
    );
  };

/** `GET /api/agents/:agentId/conversation` `?before&limit`. */
export const getAgentConversation = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: AgentParams,
) => handle(request, deps, agentConversationPage(request, { agentId: params.agentId }));

/** `GET /api/agents/:agentId/conversations/:conversationId` `?before&limit`. */
export const getPastAgentConversation = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: PastConversationParams,
) => handle(request, deps, agentConversationPage(request, params));

/** `GET /api/agents/:agentId/conversations` `?before&limit` : de la plus récente à la plus ancienne. */
export const listAgentConversations = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: AgentParams,
) =>
  handle(request, deps, async (cases) => {
    const agent = pathId(params.agentId);
    if (!agent.ok) return agent.response;
    const query = validateQuery(request, conversationQuerySchema);
    if (!query.ok) return query.response;
    return respond(
      await cases.listAgentConversations.execute({ ...query.value, agentId: agent.value }),
      (page) =>
        jsonResponse(200, {
          conversations: page.conversations.map(agentConversationDto),
          nextBefore: page.nextBefore,
        }),
    );
  });

/** `GET /api/agents/:agentId/conversation/context` : ce qui part vers l'agent (`agent.chat`). */
export const getAgentChatContext = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: AgentParams,
) =>
  handle(request, deps, async (cases) => {
    const agent = pathId(params.agentId);
    if (!agent.ok) return agent.response;
    return respond(await cases.getAgentChatContext.execute({ agentId: agent.value }), (context) =>
      jsonResponse(200, context),
    );
  });

/** `POST /api/agents/:agentId/conversation/messages` `{ content }` : 201 ; 422 : vide ou trop long. */
export const sendAgentChatMessage = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: AgentParams,
) =>
  handle(
    request,
    deps,
    async (cases) => {
      const agent = pathId(params.agentId);
      if (!agent.ok) return agent.response;
      const body = await validateBody(request, agentChatMessageSchema);
      if (!body.ok) return body.response;
      return respond(
        await cases.recordAgentChatMessage.execute({ ...body.value, agentId: agent.value }),
        ({ conversation, message }) =>
          created(`/api/agents/${agent.value}/conversation`, {
            conversation: agentConversationDto(conversation),
            message: agentMessageDto(message),
          }),
      );
    },
    "creation",
  );

/** `POST /api/agents/:agentId/conversation/replies` : réponse de l'agent, idempotente par `requestId`. */
export const recordAgentChatReply = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: AgentParams,
) =>
  handle(
    request,
    deps,
    async (cases) => {
      const agent = pathId(params.agentId);
      if (!agent.ok) return agent.response;
      const body = await validateBody(request, agentChatReplySchema);
      if (!body.ok) return body.response;
      return respond(
        await cases.recordAgentChatReply.execute({ ...body.value, agentId: agent.value }),
        ({ conversation, message }) =>
          created(`/api/agents/${agent.value}/conversation`, {
            conversation: agentConversationDto(conversation),
            message: agentMessageDto(message),
          }),
      );
    },
    "creation",
  );

/** `POST /api/agents/:agentId/conversation/new` `{}` : « Nouvelle conversation ». */
export const startAgentConversation = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: AgentParams,
) =>
  handle(
    request,
    deps,
    async (cases) => {
      const agent = pathId(params.agentId);
      if (!agent.ok) return agent.response;
      const body = await validateBody(request, agentConversationNewSchema);
      if (!body.ok) return body.response;
      return respond(
        await cases.startNewAgentConversation.execute({ agentId: agent.value }),
        (conversation) =>
          created(`/api/agents/${agent.value}/conversation`, {
            conversation: agentConversationDto(conversation),
          }),
      );
    },
    "creation",
  );

/** `DELETE /api/agents/:agentId/conversations/:conversationId` : suppression définitive. */
export const deleteAgentConversation = (
  request: Request,
  deps: OrganisationHttpDeps,
  params: PastConversationParams,
) =>
  handle(request, deps, async (cases) => {
    const agent = pathId(params.agentId);
    if (!agent.ok) return agent.response;
    const conversation = pathId(params.conversationId);
    if (!conversation.ok) return conversation.response;
    return respond(
      await cases.deleteAgentConversation.execute({
        agentId: agent.value,
        conversationId: conversation.value,
      }),
      noContent,
    );
  });
