import {
  APP_COMMAND_TYPES,
  MAX_CEO_BRIEF_DESCRIPTION_LENGTH,
  MAX_CEO_BRIEF_FIELD_LENGTH,
  MAX_CEO_BRIEF_TITLE_LENGTH,
  MAX_CEO_TEAM_SIZE,
  DELIVERABLE_REQUEST_ID_PATTERN,
  type AppCommandType,
} from "@open-space/shared/contracts";
import {
  ATTEMPT_ID_PATTERN,
  BROWSER_DOMAIN_PATTERN,
  CEO_CHAT_AUTHORS,
  CEO_CHAT_TIME_ZONE_PATTERN,
  CEO_PROPOSAL_OUTCOMES,
  CEO_REQUEST_ID_PATTERN,
  DELIVERABLE_READ_MODES,
  MAX_BROWSER_ALLOWED_DOMAINS,
  MAX_BROWSER_DOMAIN_LENGTH,
  MAX_CEO_CHAT_COMMAND_BYTES,
  MAX_CEO_CHAT_HISTORY_MESSAGES,
  MAX_CEO_CHAT_MESSAGE_LENGTH,
  MAX_CEO_CHAT_OFFICES,
  MAX_CEO_CHAT_RECRUITABLE_PROFILES,
  MAX_CEO_PROFILE_ID_LENGTH,
  MAX_CEO_CHAT_ROUTINES,
  MAX_CEO_CHAT_SUMMARY_LENGTH,
  MAX_CEO_CHAT_TASKS,
  MAX_CEO_CHAT_TURN_LENGTH,
  MAX_CEO_PROPOSAL_TITLE_LENGTH,
  MODEL_ID_PATTERN,
  PAIRING_CODE_PATTERN,
  DEFAULT_STEP_KIND,
  STEP_KINDS,
  type StepKind,
  TOOL_NAME_PATTERN,
  MAX_AGENT_TOOL_NAME_LENGTH,
  CLAUDE_CONNECTOR_REQUEST_ID_PATTERN,
  CLAUDE_DESKTOP_ENTRY_ID_PATTERN,
  isClaudeConnectorName,
  isSkillLevel,
  isSkillName,
  MAX_SKILL_LEVELS,
  type SkillLevel,
  type SkillLevels,
  MAX_REQUESTABLE_TOOLS,
  AGENT_ACTION_REQUEST_ID_PATTERN,
  type AgentActionOutcome,
  type AgentActionResult,
  canCreateAgentTasks,
  isAgentWorkflowBudget,
  MAX_ORGANISATION_WORKFLOWS,
  MAX_WORKFLOW_DESCRIPTION_LENGTH,
  MAX_WORKFLOW_STEPS,
  isAgentActionKind,
  isAgentActionRefusalCode,
  MAX_AGENT_ACTION_MESSAGE_LENGTH,
  MAX_ORGANISATION_FIELD_LENGTH,
  MAX_ORGANISATION_OFFICES,
  MAX_ORGANISATION_TEAM,
  MAX_TASK_MESSAGE_LENGTH,
  TASK_MESSAGE_ID_PATTERN,
  type Id,
  type ToolApprovalPolicy,
} from "@open-space/shared/domain";
import type { AssignTaskCommand } from "../../application/assign-task";
import type { PauseTaskCommand } from "../../application/pause-task";
import type { ResumeTaskCommand } from "../../application/resume-task";
import type { SendTaskMessageCommand } from "../../application/send-task-message";
import type { DeliverableRequest } from "../../application/resolve-deliverable-target";
import type { BrowserPolicy } from "../../domain/browser/browser-policy";
import {
  CEO_CHAT_TASK_STATUSES,
  type CeoChatContext,
  type CeoRecruitableProfile,
  type CeoChatOffice,
  type CeoChatRequest,
  type CeoChatRoutine,
  type CeoChatTask,
  type CeoChatTurn,
} from "../../domain/ceo/chat/ceo-chat-request";
import type { CeoRequest, CeoTeamMember } from "../../domain/ceo/ceo-request";
import type {
  OrganisationContext,
  OrganisationWorkflows,
} from "../../domain/organisation/organisation-context";
import { neutralizeControlCharacters } from "../../domain/text/neutralize";
import { truncate } from "./truncate";
import { parseAgentChat, parseAgentChatCancel, type AgentChatCommand } from "./agent-chat-parser";
import type { SessionSpec } from "../../domain/sessions/session-spec";
import type { ToolRef } from "../../domain/tools/tool-ref";
import { parseToolRef, parseToolRefs } from "./tool-ref-parser";

/** Commande de l'app, validée et traduite du DTO en langage du domaine. */
export type ParsedCommand =
  | { kind: "hello"; protocolVersion: number; maxProtocolVersion?: number; token: string }
  | { kind: "pair"; protocolVersion: number; maxProtocolVersion?: number; code: string }
  /** Mise à jour de l'assistant (#155) ; `force` : interrompre les agents s'il y en a. */
  | { kind: "update"; requestId: Id; force: boolean }
  | { kind: "listProjects" }
  | { kind: "decideCeo"; request: CeoRequest }
  /** `ceo.decide` lisible (requestId, task.id) mais hors contrat : refusé en `invalid_request`. */
  | { kind: "decideCeoInvalid"; requestId: Id; taskId: Id; message: string }
  /** `ceo.message` (#126) : discussion avec le CEO. */
  | AgentChatCommand
  | { kind: "chatWithCeo"; request: CeoChatRequest }
  /** `ceo.message` lisible (requestId) mais hors contrat : refusé en `invalid_request`. */
  | { kind: "chatWithCeoInvalid"; requestId: Id; message: string }
  /** `ceo.chat_cancel` (#126) : arrêter la réponse en cours. */
  | { kind: "cancelCeoChat"; requestId: Id }
  | { kind: "assign"; command: AssignTaskCommand }
  | { kind: "interrupt"; agentId: Id }
  /** Message à un agent en tâche (#420) ; la version négociée est jugée par le dispatcher. */
  | { kind: "taskMessage"; command: SendTaskMessageCommand }
  /** Pause et reprise d'une tâche (#422) ; la version négociée est jugée par le dispatcher. */
  | { kind: "pauseTask"; command: PauseTaskCommand }
  | { kind: "resumeTask"; command: ResumeTaskCommand }
  /** Issue d'une action d'organisation (#212, v23) ; la version négociée est jugée par le dispatcher. */
  | { kind: "agentActionResult"; requestId: Id; outcome: AgentActionOutcome }
  | { kind: "respond"; requestId: Id; allow: boolean; message?: string; alwaysAllow?: true }
  /** Demande de liaison d'un outil : jamais un accord (l'utilisateur décide dans le terminal). */
  | { kind: "linkTool"; tool: ToolRef }
  | { kind: "checkTools"; tools: ToolRef[] }
  /** Plugins déjà installés dans Claude (#148) : aucun champ lu. */
  | { kind: "discoverTools" }
  /** Liste des connecteurs Claude Code (#290) ; `refresh` : nouvelle lecture. */
  | { kind: "listConnectors"; refresh: boolean }
  /**
   * Ajout d'un connecteur à Claude Code (#290) : `draft` est NON fiable (champs connus seulement),
   * revalidé par le cas d'usage ; seul `requestId` est vérifié ici.
   */
  | { kind: "addConnector"; requestId: Id; draft: unknown }
  /** « Se connecter » à un connecteur (#290) : nom conforme, jugé ensuite contre la dernière liste. */
  | { kind: "loginConnector"; name: string }
  /** Retrait d'un connecteur de Claude Code (#290). */
  | { kind: "removeConnector"; requestId: Id; name: string }
  | { kind: "trustConnector"; name: string; trusted: boolean }
  /** Découverte des serveurs de Claude Desktop (#358) : aucun champ lu, le site ne désigne aucun fichier. */
  | { kind: "discoverClaudeDesktop" }
  /** Import d'une entrée découverte (#358) : identifiants conformes, jugés ensuite contre la dernière découverte. */
  | { kind: "importDesktopConnector"; requestId: Id; entryId: string }
  /** Modèles accessibles au compte (#125) : aucun champ lu. */
  | { kind: "checkModels" }
  | { kind: "checkClaudeSignIn" }
  /** Connexion à Claude depuis le site (#216) : aucun champ lu, le site ne choisit rien. */
  | { kind: "startClaudeLogin" }
  /** Commande du navigateur piloté (#120) : l'agent visé seulement, aucune entrée clavier ou souris. */
  | { kind: "browser"; action: BrowserAction; agentId: Id }
  /** Lecture ou révélation d'un livrable (#124) : forme du chemin validée par le cas d'usage. */
  | { kind: "deliverableRead"; request: DeliverableRequest }
  | { kind: "deliverableReveal"; request: DeliverableRequest };

export type BrowserAction = "watch" | "unwatch" | "stop" | "takeover" | "resume";

export type ParseResult =
  | { ok: true; command: ParsedCommand }
  /**
   * `taskId` : tâche visée par la commande invalide, lorsqu'elle est identifiable ; `requestId` :
   * demande visée, lorsqu'elle est lisible.
   */
  | { ok: false; error: string; taskId?: Id; requestId?: Id };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isDeliverableReadMode(value: unknown): value is "raw" | "compiled" {
  return typeof value === "string" && (DELIVERABLE_READ_MODES as readonly string[]).includes(value);
}

function isAttemptId(value: unknown): value is string {
  return typeof value === "string" && ATTEMPT_ID_PATTERN.test(value);
}

/** Identifiant simple (lettres, chiffres, `_`, `-`, 64 au plus) : même motif que les tentatives. */
function isIdentifier(value: unknown): value is string {
  return isAttemptId(value);
}

function isTaskMessageId(value: unknown): value is string {
  return typeof value === "string" && TASK_MESSAGE_ID_PATTERN.test(value);
}

function isCommandType(value: unknown): value is AppCommandType {
  return typeof value === "string" && (APP_COMMAND_TYPES as readonly string[]).includes(value);
}

/** Liste exhaustive des politiques d'approbation, vérifiée à la compilation. */
const TOOL_APPROVAL_RECORD: Record<ToolApprovalPolicy, true> = {
  ask_always: true,
  auto_read_only: true,
};

function isToolApprovalPolicy(value: unknown): value is ToolApprovalPolicy {
  return typeof value === "string" && Object.hasOwn(TOOL_APPROVAL_RECORD, value);
}

/**
 * Valide la config d'agent embarquée dans `task.assign` (champs superflus retirés) et la traduit en
 * spécification de session ; le dossier de travail vient de la commande.
 */
export function parseSessionSpec(value: unknown, workingDirectory: string): SessionSpec | null {
  if (!isRecord(value)) return null;
  const { id, name, systemPrompt, allowedTools, toolApproval, model } = value;
  if (!isNonEmptyString(id) || !isNonEmptyString(name)) return null;
  if (!isToolApprovalPolicy(toolApproval)) return null;
  if (typeof systemPrompt !== "string" || typeof model !== "string") return null;
  // Modèle : identifiant simple (jamais une option de CLI) ; vide = modèle par défaut.
  if (model !== "" && !MODEL_ID_PATTERN.test(model)) return null;
  // Noms d'outils seulement : pas de règles (`Bash(*)`), virgules ni valeurs commençant par `-`.
  if (
    !Array.isArray(allowedTools) ||
    !allowedTools.every((t) => typeof t === "string" && TOOL_NAME_PATTERN.test(t))
  ) {
    return null;
  }
  // Liste mal formée : aucune spécification (fermé par construction, jamais une spécification sans
  // restriction) ; l'appelant en tire l'`error` avec `taskId`.
  const requestable = parseRequestableTools(value.requestableTools);
  if (requestable && !requestable.ok) return null;
  const skills = parseSkillLevels(value.skillLevels);
  if (skills && !skills.ok) return null;
  return {
    agentId: id,
    systemPrompt,
    model,
    allowedTools: [...allowedTools],
    toolApproval,
    ...(requestable ? { requestableTools: requestable.tools } : {}),
    ...(skills ? { skillLevels: skills.levels } : {}),
    workingDirectory,
  };
}

/**
 * `skillLevels` de `task.assign` (#209, v22) : absent = `undefined` ; sinon objet d'au plus
 * `MAX_SKILL_LEVELS` entrées, clés conformes à `isSkillName`, valeurs `never` | `ask` | `auto`.
 * Valeurs non fiables : une forme invalide refuse la commande.
 */
function parseSkillLevels(
  value: unknown,
): { ok: true; levels: SkillLevels } | { ok: false; message: string } | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value) || Array.isArray(value)) {
    return { ok: false, message: "skillLevels doit être un objet" };
  }
  const entries = Object.entries(value);
  if (entries.length > MAX_SKILL_LEVELS) {
    return { ok: false, message: `skillLevels : au plus ${MAX_SKILL_LEVELS} skills` };
  }
  const levels: Record<string, SkillLevel> = {};
  for (const [name, level] of entries) {
    if (!isSkillName(name)) return { ok: false, message: "skillLevels : nom de skill invalide" };
    if (!isSkillLevel(level)) return { ok: false, message: "skillLevels : niveau invalide" };
    Object.defineProperty(levels, name, {
      value: level,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return { ok: true, levels };
}

/**
 * `requestableTools` de `task.assign` (#69) : absent = `undefined` ; sinon tableau d'au plus
 * `MAX_REQUESTABLE_TOOLS` noms conformes à `TOOL_NAME_PATTERN`, chacun d'au plus
 * `MAX_AGENT_TOOL_NAME_LENGTH` caractères, sans doublon. Appliquée dès qu'elle est présente, quelle
 * que soit la version de protocole négociée : une restriction ne doit jamais être ignorée.
 */
function parseRequestableTools(
  value: unknown,
): { ok: true; tools: string[] } | { ok: false; message: string } | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return { ok: false, message: "requestableTools doit être une liste" };
  if (value.length > MAX_REQUESTABLE_TOOLS) {
    return { ok: false, message: `requestableTools : au plus ${MAX_REQUESTABLE_TOOLS} outils` };
  }
  const tools: string[] = [];
  for (const name of value as unknown[]) {
    if (
      typeof name !== "string" ||
      name.length > MAX_AGENT_TOOL_NAME_LENGTH ||
      !TOOL_NAME_PATTERN.test(name)
    ) {
      return { ok: false, message: "requestableTools : nom d'outil invalide" };
    }
    if (tools.includes(name)) {
      return { ok: false, message: "requestableTools : nom d'outil en double" };
    }
    tools.push(name);
  }
  return { ok: true, tools };
}

/**
 * `organisation.workflows` (#213, v24, valeurs non fiables) : absent = `undefined` ; sinon catalogue
 * d'au plus `MAX_ORGANISATION_WORKFLOWS` workflows (identifiants uniques, nom de 1 à
 * `MAX_ORGANISATION_FIELD_LENGTH`, description d'au plus `MAX_WORKFLOW_DESCRIPTION_LENGTH`, nombre
 * d'étapes de 1 à `MAX_WORKFLOW_STEPS`, agents distincts de l'équipe et pas plus nombreux que les
 * étapes), `truncated` et `needsRepair` booléens, budgets conformes à `isAgentWorkflowBudget`.
 */
function parseWorkflowsContext(
  value: unknown,
  team: OrganisationContext["team"],
): { ok: true; workflows: OrganisationWorkflows } | { ok: false; message: string } | undefined {
  if (value === undefined) return undefined;
  const invalid = (detail: string) => bad(`organisation : workflows : ${detail}`);
  if (!isRecord(value)) return invalid("doit être un objet");
  const rawCatalog = boundedList(value.catalog, MAX_ORGANISATION_WORKFLOWS);
  if (!rawCatalog) return invalid(`au plus ${MAX_ORGANISATION_WORKFLOWS} workflows`);
  const catalog: OrganisationWorkflows["catalog"] = [];
  for (const raw of rawCatalog) {
    if (
      !isRecord(raw) ||
      !isBoundedText(raw.workflowId, MAX_ORGANISATION_FIELD_LENGTH, true) ||
      !isBoundedText(raw.name, MAX_ORGANISATION_FIELD_LENGTH, true) ||
      !isBoundedText(raw.description, MAX_WORKFLOW_DESCRIPTION_LENGTH, false) ||
      typeof raw.stepCount !== "number" ||
      !Number.isInteger(raw.stepCount) ||
      raw.stepCount < 1 ||
      raw.stepCount > MAX_WORKFLOW_STEPS ||
      typeof raw.needsRepair !== "boolean"
    ) {
      return invalid("workflow invalide");
    }
    const agentIds = boundedList(raw.agentIds, raw.stepCount);
    if (
      !agentIds ||
      !agentIds.every(
        (id) => typeof id === "string" && team.some((member) => member.agentId === id),
      ) ||
      !allDistinct(agentIds as string[])
    ) {
      return invalid("agents du workflow hors de l'équipe, en double ou trop nombreux");
    }
    catalog.push({
      workflowId: raw.workflowId,
      name: raw.name,
      description: raw.description,
      stepCount: raw.stepCount,
      agentIds: agentIds as string[],
      needsRepair: raw.needsRepair,
    });
  }
  if (!allDistinct(catalog.map((workflow) => workflow.workflowId))) {
    return invalid("workflowId en double");
  }
  const { truncated, remainingWorkflowCreations, remainingWorkflowStarts } = value;
  if (typeof truncated !== "boolean") return invalid("truncated doit être un booléen");
  if (
    typeof remainingWorkflowCreations !== "number" ||
    typeof remainingWorkflowStarts !== "number" ||
    !isAgentWorkflowBudget(remainingWorkflowCreations, remainingWorkflowStarts)
  ) {
    return invalid("budgets hors bornes");
  }
  return {
    ok: true,
    workflows: { catalog, truncated, remainingWorkflowCreations, remainingWorkflowStarts },
  };
}

/**
 * `organisation` de `task.assign` (#212, v23, valeurs non fiables) : absent = `undefined` ; sinon
 * bureaux (au plus `MAX_ORGANISATION_OFFICES`, identifiants uniques), équipe (au plus
 * `MAX_ORGANISATION_TEAM`, identifiants uniques, bureau parmi les bureaux), textes de 1 à
 * `MAX_ORGANISATION_FIELD_LENGTH` caractères (rôle vide permis), profondeur et budget conformes à
 * `canCreateAgentTasks`. Champs superflus retirés ; une forme invalide refuse la commande.
 */
function parseOrganisationContext(
  value: unknown,
): { ok: true; context: OrganisationContext } | { ok: false; message: string } | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return bad("organisation doit être un objet");
  const text = (field: unknown, required: boolean): field is string =>
    isBoundedText(field, MAX_ORGANISATION_FIELD_LENGTH, required);
  const rawOffices = boundedList(value.offices, MAX_ORGANISATION_OFFICES);
  if (!rawOffices) return bad(`organisation : au plus ${MAX_ORGANISATION_OFFICES} bureaux`);
  const offices: OrganisationContext["offices"] = [];
  for (const raw of rawOffices) {
    if (!isRecord(raw) || !text(raw.officeId, true) || !text(raw.name, true)) {
      return bad("organisation : bureau invalide");
    }
    offices.push({ officeId: raw.officeId, name: raw.name });
  }
  if (!allDistinct(offices.map((office) => office.officeId))) {
    return bad("organisation : officeId en double");
  }
  const rawTeam = boundedList(value.team, MAX_ORGANISATION_TEAM);
  if (!rawTeam) return bad(`organisation : au plus ${MAX_ORGANISATION_TEAM} agents`);
  const team: OrganisationContext["team"] = [];
  for (const raw of rawTeam) {
    if (
      !isRecord(raw) ||
      !text(raw.agentId, true) ||
      !text(raw.name, true) ||
      !text(raw.role, false) ||
      !text(raw.officeId, true) ||
      !offices.some((office) => office.officeId === raw.officeId)
    ) {
      return bad("organisation : agent invalide");
    }
    team.push({ agentId: raw.agentId, name: raw.name, role: raw.role, officeId: raw.officeId });
  }
  if (!allDistinct(team.map((member) => member.agentId))) {
    return bad("organisation : agentId en double");
  }
  const { sourceDepth, remainingTaskCreations } = value;
  if (
    typeof sourceDepth !== "number" ||
    typeof remainingTaskCreations !== "number" ||
    !canCreateAgentTasks(sourceDepth, remainingTaskCreations)
  ) {
    return bad("organisation : profondeur ou budget de création hors bornes");
  }
  const workflows = parseWorkflowsContext(value.workflows, team);
  if (workflows && !workflows.ok) return workflows;
  return {
    ok: true,
    context: {
      offices,
      team,
      sourceDepth,
      remainingTaskCreations,
      ...(workflows ? { workflows: workflows.workflows } : {}),
    },
  };
}

const isId = (value: unknown): value is string =>
  isBoundedText(value, MAX_ORGANISATION_FIELD_LENGTH, true);

/**
 * Résultat d'une action (champs superflus retirés), ou `null` s'il est hors contrat : sorte connue,
 * identifiants de 1 à `MAX_ORGANISATION_FIELD_LENGTH` caractères ; `create_task` : `todo` | `backlog`
 * sans `workflowRun`, ou `in_progress` avec `workflowRun` (#213). La cohérence avec la demande est
 * jugée par le bureau des actions, qui connaît la demande.
 */
function parseActionResult(result: unknown): AgentActionResult | null {
  if (!isRecord(result) || !isAgentActionKind(result.kind)) return null;
  switch (result.kind) {
    case "create_workflow":
      return isId(result.workflowId)
        ? { kind: "create_workflow", workflowId: result.workflowId }
        : null;
    case "start_workflow": {
      const { runId, workflowId, agentId, taskId } = result;
      return isId(runId) && isId(workflowId) && isId(agentId) && isId(taskId)
        ? { kind: "start_workflow", runId, workflowId, agentId, taskId }
        : null;
    }
    case "create_task": {
      const { taskId, officeId, taskStatus, workflowRun } = result;
      if (!isId(taskId) || !isId(officeId)) return null;
      if (workflowRun === undefined) {
        return taskStatus === "todo" || taskStatus === "backlog"
          ? { kind: "create_task", taskId, taskStatus, officeId }
          : null;
      }
      if (
        taskStatus !== "in_progress" ||
        !isRecord(workflowRun) ||
        !isId(workflowRun.runId) ||
        !isId(workflowRun.workflowId) ||
        !isId(workflowRun.agentId)
      ) {
        return null;
      }
      return {
        kind: "create_task",
        taskId,
        taskStatus,
        officeId,
        workflowRun: {
          runId: workflowRun.runId,
          workflowId: workflowRun.workflowId,
          agentId: workflowRun.agentId,
        },
      };
    }
  }
}

/**
 * `agent.action_result` (#212) : `requestId` conforme (sinon illisible : `error` seule), puis issue
 * `done` (sorte connue, `taskId` / `officeId` de 1 à `MAX_ORGANISATION_FIELD_LENGTH`, `taskStatus`
 * `todo` | `backlog`) ou `refused` (code connu, message neutralisé et coupé). Hors contrat : `error`
 * avec `requestId` ; la demande reste en attente.
 */
function parseAgentActionResult(data: Record<string, unknown>): ParseResult {
  const { requestId, outcome } = data;
  if (typeof requestId !== "string" || !AGENT_ACTION_REQUEST_ID_PATTERN.test(requestId)) {
    return { ok: false, error: "agent.action_result : requestId invalide" };
  }
  const invalid = (message: string): ParseResult => ({
    ok: false,
    error: `agent.action_result : ${message}`,
    requestId,
  });
  if (!isRecord(outcome)) return invalid("outcome invalide");
  if (outcome.status === "done") {
    const parsed = parseActionResult(outcome.result);
    if (parsed === null) return invalid("result invalide (sorte, identifiants ou statut)");
    return {
      ok: true,
      command: {
        kind: "agentActionResult",
        requestId,
        outcome: { status: "done", result: parsed },
      },
    };
  }
  if (outcome.status === "refused") {
    const { code, message } = outcome;
    if (!isAgentActionRefusalCode(code) || typeof message !== "string") {
      return invalid("refus invalide (code ou message)");
    }
    return {
      ok: true,
      command: {
        kind: "agentActionResult",
        requestId,
        outcome: {
          status: "refused",
          code,
          message: truncate(neutralizeControlCharacters(message), MAX_AGENT_ACTION_MESSAGE_LENGTH)
            .value,
        },
      },
    };
  }
  return invalid("status inconnu");
}

/**
 * Politique du navigateur de `task.assign` : absente = `undefined` ; sinon objet dont la liste
 * facultative `allowedDomains` respecte le motif, les bornes et l'absence de doublon.
 */
function parseBrowserPolicy(
  value: unknown,
): { ok: true; policy: BrowserPolicy | undefined } | { ok: false; message: string } {
  if (value === undefined) return { ok: true, policy: undefined };
  if (!isRecord(value)) return { ok: false, message: "browser : objet attendu" };
  const { allowedDomains } = value;
  if (allowedDomains === undefined) return { ok: true, policy: {} };
  if (!Array.isArray(allowedDomains)) {
    return { ok: false, message: "browser : allowedDomains doit être une liste" };
  }
  if (allowedDomains.length > MAX_BROWSER_ALLOWED_DOMAINS) {
    return {
      ok: false,
      message: `browser : au plus ${MAX_BROWSER_ALLOWED_DOMAINS} domaines autorisés`,
    };
  }
  const domains: string[] = [];
  for (const domain of allowedDomains as unknown[]) {
    if (
      typeof domain !== "string" ||
      domain.length > MAX_BROWSER_DOMAIN_LENGTH ||
      !BROWSER_DOMAIN_PATTERN.test(domain)
    ) {
      return { ok: false, message: "browser : domaine autorisé invalide (nom d'hôte attendu)" };
    }
    domains.push(domain);
  }
  if (new Set(domains).size !== domains.length) {
    return { ok: false, message: "browser : domaine autorisé en double" };
  }
  return { ok: true, policy: { allowedDomains: domains } };
}

function isStepKind(value: unknown): value is StepKind {
  return typeof value === "string" && (STEP_KINDS as readonly string[]).includes(value);
}

/** Texte d'un membre ou d'une tâche : chaîne d'au plus `max` caractères, non vide si `required`. */
function isBoundedText(value: unknown, max: number, required: boolean): value is string {
  return typeof value === "string" && value.length <= max && (!required || value.length > 0);
}

/** Membre de l'équipe (champs superflus retirés), ou `null` s'il est hors contrat. */
function parseTeamMember(value: unknown): CeoTeamMember | null {
  if (!isRecord(value)) return null;
  const { agentId, name, role, officeId, officeName, project, busy } = value;
  if (!isNonEmptyString(agentId) || !isNonEmptyString(officeId)) return null;
  if (!isBoundedText(name, MAX_CEO_BRIEF_FIELD_LENGTH, true)) return null;
  if (!isBoundedText(role, MAX_CEO_BRIEF_FIELD_LENGTH, true)) return null;
  if (!isBoundedText(officeName, MAX_CEO_BRIEF_FIELD_LENGTH, false)) return null;
  if (!isBoundedText(project, MAX_CEO_BRIEF_FIELD_LENGTH, false)) return null;
  if (typeof busy !== "boolean") return null;
  return { agentId, name, role, officeId, officeName, project, busy };
}

/**
 * Traduit `ceo.decide` : identifiants illisibles (`requestId`, `task.id`) → `error` ; reste hors
 * contrat (forme, bornes, `agentId` en double, modèle) → refus `invalid_request` par le cas d'usage.
 */
function parseCeoDecide(data: Record<string, unknown>): ParseResult {
  const { requestId, task, team, model } = data;
  const taskId = isRecord(task) && isNonEmptyString(task.id) ? task.id : undefined;
  const withTask = taskId === undefined ? {} : { taskId };
  if (typeof requestId !== "string" || !CEO_REQUEST_ID_PATTERN.test(requestId)) {
    return { ok: false, error: "ceo.decide : requestId invalide", ...withTask };
  }
  if (taskId === undefined) return { ok: false, error: "ceo.decide : task.id requis" };

  const refuse = (message: string): ParseResult => ({
    ok: true,
    command: { kind: "decideCeoInvalid", requestId, taskId, message },
  });
  const { title, description } = task as Record<string, unknown>;
  if (!isBoundedText(title, MAX_CEO_BRIEF_TITLE_LENGTH, true))
    return refuse("titre de tâche invalide");
  if (!isBoundedText(description, MAX_CEO_BRIEF_DESCRIPTION_LENGTH, false)) {
    return refuse("description de tâche invalide");
  }
  if (!Array.isArray(team) || team.length > MAX_CEO_TEAM_SIZE) {
    return refuse(`équipe invalide (au plus ${MAX_CEO_TEAM_SIZE} agents)`);
  }
  const members: CeoTeamMember[] = [];
  for (const raw of team as unknown[]) {
    const member = parseTeamMember(raw);
    if (!member) return refuse("agent de l'équipe invalide");
    members.push(member);
  }
  if (new Set(members.map((m) => m.agentId)).size !== members.length) {
    return refuse("agentId en double dans l'équipe");
  }
  // Modèle : identifiant simple (jamais une option de CLI) ; vide = modèle par défaut.
  if (typeof model !== "string" || (model !== "" && !MODEL_ID_PATTERN.test(model))) {
    return refuse("modèle invalide");
  }
  return {
    ok: true,
    command: {
      kind: "decideCeo",
      request: { requestId, task: { id: taskId, title, description }, team: members, model },
    },
  };
}

type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

const bad = (message: string): { ok: false; message: string } => ({ ok: false, message });

/** Liste d'au plus `max` éléments, ou `null`. */
function boundedList(value: unknown, max: number): unknown[] | null {
  return Array.isArray(value) && value.length <= max ? (value as unknown[]) : null;
}

/** Vrai si les identifiants sont tous distincts. */
function allDistinct(ids: readonly string[]): boolean {
  return new Set(ids).size === ids.length;
}

/** Message de l'historique (champs superflus retirés), ou `null` s'il est hors contrat. */
function parseChatTurn(value: unknown): CeoChatTurn | null {
  if (!isRecord(value)) return null;
  const { author, text, proposal } = value;
  if (typeof author !== "string" || !(CEO_CHAT_AUTHORS as readonly string[]).includes(author)) {
    return null;
  }
  if (!isBoundedText(text, MAX_CEO_CHAT_TURN_LENGTH, false)) return null;
  if (proposal === undefined) {
    return text === "" ? null : { author: author as CeoChatTurn["author"], text };
  }
  if (author !== "ceo" || !isRecord(proposal)) return null;
  const { title, agentId, outcome } = proposal;
  if (!isBoundedText(title, MAX_CEO_PROPOSAL_TITLE_LENGTH, false)) return null;
  if (!isNonEmptyString(agentId)) return null;
  if (
    typeof outcome !== "string" ||
    !(CEO_PROPOSAL_OUTCOMES as readonly string[]).includes(outcome)
  ) {
    return null;
  }
  return {
    author: "ceo",
    text,
    proposal: {
      title,
      agentId,
      outcome: outcome as NonNullable<CeoChatTurn["proposal"]>["outcome"],
    },
  };
}

function parseChatOffice(value: unknown): CeoChatOffice | null {
  if (!isRecord(value)) return null;
  const { officeId, name, project } = value;
  if (!isNonEmptyString(officeId)) return null;
  if (!isBoundedText(name, MAX_CEO_BRIEF_FIELD_LENGTH, true)) return null;
  if (!isBoundedText(project, MAX_CEO_BRIEF_FIELD_LENGTH, false)) return null;
  const { seats, headcount } = value;
  if (seats === undefined && headcount === undefined) return { officeId, name, project };
  if (!isCount(seats) || !isCount(headcount)) return null;
  return { officeId, name, project, seats, headcount };
}

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function parseRecruitableProfile(value: unknown): CeoRecruitableProfile | null {
  if (!isRecord(value)) return null;
  const { profileId, role } = value;
  if (!isBoundedText(profileId, MAX_CEO_PROFILE_ID_LENGTH, true)) return null;
  if (!isBoundedText(role, MAX_CEO_BRIEF_FIELD_LENGTH, true)) return null;
  return { profileId, role };
}

function parseChatTask(value: unknown): CeoChatTask | null {
  if (!isRecord(value)) return null;
  const { taskId, title, status, officeId, agentId, failed } = value;
  if (!isNonEmptyString(taskId) || !isNonEmptyString(officeId)) return null;
  if (!isBoundedText(title, MAX_CEO_BRIEF_TITLE_LENGTH, true)) return null;
  if (
    typeof status !== "string" ||
    !(CEO_CHAT_TASK_STATUSES as readonly string[]).includes(status)
  ) {
    return null;
  }
  if (agentId !== null && !isNonEmptyString(agentId)) return null;
  if (typeof failed !== "boolean") return null;
  return { taskId, title, status: status as CeoChatTask["status"], officeId, agentId, failed };
}

function parseChatRoutine(value: unknown): CeoChatRoutine | null {
  if (!isRecord(value)) return null;
  const { routineId, title, active, officeId, assigneeName, scheduleLabel, nextRunAt } = value;
  if (!isNonEmptyString(routineId) || !isNonEmptyString(officeId)) return null;
  if (!isBoundedText(title, MAX_CEO_BRIEF_TITLE_LENGTH, true)) return null;
  if (typeof active !== "boolean") return null;
  if (!isBoundedText(assigneeName, MAX_CEO_BRIEF_FIELD_LENGTH, false)) return null;
  if (!isBoundedText(scheduleLabel, MAX_CEO_BRIEF_FIELD_LENGTH, false)) return null;
  if (nextRunAt !== null && !(typeof nextRunAt === "number" && Number.isFinite(nextRunAt))) {
    return null;
  }
  return { routineId, title, active, officeId, assigneeName, scheduleLabel, nextRunAt };
}

/** Traduit une liste d'éléments avec `parse` ; refuse au premier élément hors contrat. */
function parseList<T>(
  value: unknown,
  max: number,
  label: string,
  parse: (item: unknown) => T | null,
): Parsed<T[]> {
  const list = boundedList(value, max);
  if (!list) return bad(`${label} invalides (au plus ${max})`);
  const items: T[] = [];
  for (const raw of list) {
    const item = parse(raw);
    if (item === null) return bad(`${label} : élément invalide`);
    items.push(item);
  }
  return { ok: true, value: items };
}

/** Plus grande valeur d'une `Date` en millisecondes. */
const MAX_DATE_MS = 8.64e15;

/** Contexte de l'entreprise : formes, bornes, unicité des identifiants, équipe ↔ bureaux. */
function parseChatContext(value: unknown): Parsed<CeoChatContext> {
  if (!isRecord(value)) return bad("contexte invalide");
  const { now, timeZone, tasksTruncated, routinesTruncated } = value;
  // Plage d'une `Date` : au-delà, `toISOString()` lèverait plus loin.
  if (typeof now !== "number" || !Number.isFinite(now) || now < 0 || now > MAX_DATE_MS) {
    return bad("heure du contexte invalide");
  }
  if (typeof timeZone !== "string" || !CEO_CHAT_TIME_ZONE_PATTERN.test(timeZone)) {
    return bad("fuseau horaire invalide");
  }
  if (typeof tasksTruncated !== "boolean" || typeof routinesTruncated !== "boolean") {
    return bad("indicateur de troncature invalide");
  }
  const offices = parseList(value.offices, MAX_CEO_CHAT_OFFICES, "bureaux", parseChatOffice);
  if (!offices.ok) return offices;
  if (!allDistinct(offices.value.map((o) => o.officeId))) return bad("bureau en double");
  const team = parseList(value.team, MAX_CEO_TEAM_SIZE, "équipe", parseTeamMember);
  if (!team.ok) return team;
  if (!allDistinct(team.value.map((m) => m.agentId))) return bad("agentId en double dans l'équipe");
  const officeIds = new Set(offices.value.map((o) => o.officeId));
  if (team.value.some((member) => !officeIds.has(member.officeId))) {
    return bad("bureau d'un agent absent des bureaux");
  }
  const tasks = parseList(value.tasks, MAX_CEO_CHAT_TASKS, "tâches", parseChatTask);
  if (!tasks.ok) return tasks;
  if (!allDistinct(tasks.value.map((t) => t.taskId))) return bad("tâche en double");
  const routines = parseList(value.routines, MAX_CEO_CHAT_ROUTINES, "routines", parseChatRoutine);
  if (!routines.ok) return routines;
  if (!allDistinct(routines.value.map((r) => r.routineId))) return bad("routine en double");
  let recruitableProfiles: CeoRecruitableProfile[] | undefined;
  if (value.recruitableProfiles !== undefined) {
    const profiles = parseList(
      value.recruitableProfiles,
      MAX_CEO_CHAT_RECRUITABLE_PROFILES,
      "profils recrutables",
      parseRecruitableProfile,
    );
    if (!profiles.ok) return profiles;
    if (!allDistinct(profiles.value.map((p) => p.profileId))) return bad("profil en double");
    recruitableProfiles = profiles.value;
  }
  return {
    ok: true,
    value: {
      now,
      timeZone,
      offices: offices.value,
      team: team.value,
      tasks: tasks.value,
      tasksTruncated,
      routines: routines.value,
      routinesTruncated,
      ...(recruitableProfiles === undefined ? {} : { recruitableProfiles }),
    },
  };
}

/**
 * Traduit `ceo.message` (#126) : `requestId` illisible → `error` ; reste hors contrat (forme, bornes,
 * unicité, taille de la commande, modèle) → refus `invalid_request`, sans session. Le refus ne
 * reprend jamais le contenu reçu.
 */
function parseCeoMessage(data: Record<string, unknown>, raw: string): ParseResult {
  const { requestId } = data;
  if (typeof requestId !== "string" || !CEO_REQUEST_ID_PATTERN.test(requestId)) {
    return { ok: false, error: "ceo.message : requestId invalide" };
  }
  const refuse = (message: string): ParseResult => ({
    ok: true,
    command: { kind: "chatWithCeoInvalid", requestId, message },
  });
  if (Buffer.byteLength(raw, "utf8") > MAX_CEO_CHAT_COMMAND_BYTES) {
    return refuse("commande trop volumineuse");
  }
  const message = typeof data.message === "string" ? data.message.trim() : "";
  if (message === "" || message.length > MAX_CEO_CHAT_MESSAGE_LENGTH) {
    return refuse(`message invalide (1 à ${MAX_CEO_CHAT_MESSAGE_LENGTH} caractères)`);
  }
  const history = parseList(
    data.history,
    MAX_CEO_CHAT_HISTORY_MESSAGES,
    "historique",
    parseChatTurn,
  );
  if (!history.ok) return refuse(history.message);
  const summary = typeof data.summary === "string" ? data.summary.trim() : null;
  if (summary === null || summary.length > MAX_CEO_CHAT_SUMMARY_LENGTH) {
    return refuse("résumé invalide");
  }
  const context = parseChatContext(data.context);
  if (!context.ok) return refuse(context.message);
  // Modèle : identifiant simple (jamais une option de CLI) ; vide = modèle par défaut.
  const { model } = data;
  if (typeof model !== "string" || (model !== "" && !MODEL_ID_PATTERN.test(model))) {
    return refuse("modèle invalide");
  }
  return {
    ok: true,
    command: {
      kind: "chatWithCeo",
      request: {
        requestId,
        message,
        history: history.value,
        summary,
        context: context.value,
        model,
      },
    },
  };
}

/** `ceo.chat_cancel` (#126) : `requestId` lisible, sinon `error`. */
function parseCeoChatCancel(data: Record<string, unknown>): ParseResult {
  const { requestId } = data;
  if (typeof requestId !== "string" || !CEO_REQUEST_ID_PATTERN.test(requestId)) {
    return { ok: false, error: "ceo.chat_cancel : requestId invalide" };
  }
  return { ok: true, command: { kind: "cancelCeoChat", requestId } };
}

/**
 * Brouillon de connecteur de `connector.add` (#290, valeur NON fiable) : seuls les champs connus
 * (`name`, `transport`, `command`, `url`) lus comme texte sont conservés (aucun `env`, `headers` ni
 * champ imprévu ne passe). Ce qui n'est pas un objet devient `undefined` : le cas d'usage répond
 * `invalid_connector`. La validation de fond (règles partagées, programme résolu) y est faite.
 */
function pickConnectorDraft(value: unknown): unknown {
  if (!isRecord(value)) return undefined;
  const draft: Record<string, unknown> = {};
  for (const key of ["name", "transport", "command", "url"] as const) {
    const field = value[key];
    if (typeof field === "string") draft[key] = field;
    else if (field !== undefined) draft[key] = null;
  }
  return draft;
}

/** Longueur maximale de `bridge.update.requestId` (renvoyé tel quel dans les réponses). */
const MAX_UPDATE_REQUEST_ID = 200;

/**
 * Plage de protocole de `app.hello` / `app.pair` : entiers ≥ 1, minimum (`protocolVersion`) ≤ maximum
 * (`maxProtocolVersion`, facultatif). Renvoie `null` si elle est illisible.
 */
function parseProtocolRange(
  data: Record<string, unknown>,
): { protocolVersion: number; maxProtocolVersion?: number } | null {
  const { protocolVersion, maxProtocolVersion } = data;
  if (!isProtocolVersion(protocolVersion)) return null;
  if (maxProtocolVersion === undefined) return { protocolVersion };
  if (!isProtocolVersion(maxProtocolVersion) || maxProtocolVersion < protocolVersion) return null;
  return { protocolVersion, maxProtocolVersion };
}

function isProtocolVersion(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1;
}

/**
 * `task.assign` et `task.resume` (#422) : mêmes champs, mêmes refus. La reprise n'a ni consigne ni sorte
 * d'étape : elle garde celles de la tâche en pause.
 */
function parseAssignment(
  data: Record<string, unknown>,
  type: "task.assign" | "task.resume",
): ParseResult {
  const resuming = type === "task.resume";
  // Validation de forme uniquement : le confinement de workingDirectory à la racine
  // autorisée est fait au moment de l'exécution (voir le contrat dans protocol.ts).
  const spec = isNonEmptyString(data.workingDirectory)
    ? parseSessionSpec(data.agent, data.workingDirectory)
    : null;
  // Outils à demander (#69, valeurs non fiables) : liste mal formée = refus, aucune session.
  if (isNonEmptyString(data.taskId) && isRecord(data.agent)) {
    const requestable = parseRequestableTools(data.agent.requestableTools);
    if (requestable && !requestable.ok) {
      return { ok: false, error: `${type} : ${requestable.message}`, taskId: data.taskId };
    }
  }
  // Niveaux par skill (#209, valeurs non fiables) : forme invalide = refus, aucune session.
  if (isNonEmptyString(data.taskId) && isRecord(data.agent)) {
    const skills = parseSkillLevels(data.agent.skillLevels);
    if (skills && !skills.ok) {
      return { ok: false, error: `${type} : ${skills.message}`, taskId: data.taskId };
    }
  }
  // Contexte d'organisation (#212, valeurs non fiables) : hors bornes = refus, aucune session.
  const organisation = parseOrganisationContext(data.organisation);
  if (isNonEmptyString(data.taskId) && organisation && !organisation.ok) {
    return { ok: false, error: `${type} : ${organisation.message}`, taskId: data.taskId };
  }
  // `attemptId` est une valeur non fiable renvoyée à l'app : forme stricte exigée.
  if (isNonEmptyString(data.taskId) && !isAttemptId(data.attemptId)) {
    return {
      ok: false,
      error: `${type} : attemptId requis (1 à 64 caractères : lettres, chiffres, _ et -)`,
      taskId: data.taskId,
    };
  }
  // `stepKind` absent = étape de travail ; présent mais inconnu : refus, aucune session.
  if (
    isNonEmptyString(data.taskId) &&
    !resuming &&
    data.stepKind !== undefined &&
    !isStepKind(data.stepKind)
  ) {
    return {
      ok: false,
      error: `${type} : stepKind invalide (attendu : ${STEP_KINDS.join(" ou ")})`,
      taskId: data.taskId,
    };
  }
  // `tools` absent = aucun outil externe ; liste mal formée : refus, aucune session.
  const tools = data.tools === undefined ? undefined : parseToolRefs(data.tools);
  if (isNonEmptyString(data.taskId) && tools && !tools.ok) {
    return { ok: false, error: `${type} : ${tools.message}`, taskId: data.taskId };
  }
  // Politique du navigateur : absente = sans restriction de domaine ; mal formée : refus.
  const browser = parseBrowserPolicy(data.browser);
  if (isNonEmptyString(data.taskId) && !browser.ok) {
    return { ok: false, error: `${type} : ${browser.message}`, taskId: data.taskId };
  }
  if (
    !isNonEmptyString(data.taskId) ||
    !isAttemptId(data.attemptId) ||
    !spec ||
    !(resuming || isNonEmptyString(data.prompt))
  ) {
    return {
      ok: false,
      error: `${type} : taskId, agent${resuming ? " et workingDirectory" : ", workingDirectory et prompt"} requis`,
      // Sans la tâche, le site ne pourrait pas relier le refus à sa carte (#463).
      ...(isNonEmptyString(data.taskId) ? { taskId: data.taskId } : {}),
    };
  }
  const command = {
    taskId: data.taskId,
    attemptId: data.attemptId,
    spec,
    ...(tools?.ok ? { tools: tools.tools } : {}),
    ...(browser.ok && browser.policy ? { browser: browser.policy } : {}),
    ...(organisation?.ok ? { organisation: organisation.context } : {}),
  };
  if (resuming) return { ok: true, command: { kind: "resumeTask", command } };
  return {
    ok: true,
    command: {
      kind: "assign",
      command: {
        ...command,
        prompt: String(data.prompt),
        stepKind: isStepKind(data.stepKind) ? data.stepKind : DEFAULT_STEP_KIND,
      },
    },
  };
}

function parseTaskPause(data: Record<string, unknown>): ParseResult {
  const { taskId, attemptId } = data;
  if (!isNonEmptyString(taskId)) return { ok: false, error: "task.pause : taskId requis" };
  if (!isAttemptId(attemptId)) {
    return { ok: false, error: "task.pause : attemptId invalide", taskId };
  }
  return { ok: true, command: { kind: "pauseTask", command: { taskId, attemptId } } };
}

/** `task.message` (#420) : texte rogné, jamais coupé ; un refus garde de quoi retrouver le message. */
function parseTaskMessage(data: Record<string, unknown>): ParseResult {
  const { taskId, attemptId, messageId, text } = data;
  const known = {
    ...(isNonEmptyString(taskId) ? { taskId } : {}),
    ...(isTaskMessageId(messageId) ? { requestId: messageId } : {}),
  };
  const refuse = (error: string): ParseResult => ({
    ok: false,
    error: `task.message : ${error}`,
    ...known,
  });
  if (!isNonEmptyString(taskId)) return refuse("taskId requis");
  if (!isAttemptId(attemptId)) return refuse("attemptId invalide");
  if (!isTaskMessageId(messageId)) return refuse("messageId invalide");
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (trimmed === "" || trimmed.length > MAX_TASK_MESSAGE_LENGTH) {
    return refuse(`texte requis, au plus ${MAX_TASK_MESSAGE_LENGTH} caractères`);
  }
  return {
    ok: true,
    command: { kind: "taskMessage", command: { taskId, attemptId, messageId, text: trimmed } },
  };
}

/** Valide strictement un message brut reçu de l'app (non fiable) et le traduit en commande applicative. */
export function parseAppCommand(raw: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: "JSON invalide" };
  }
  if (!isRecord(data)) return { ok: false, error: "le message doit être un objet JSON" };
  if (!isCommandType(data.type)) return { ok: false, error: "type de commande inconnu" };

  switch (data.type) {
    case "app.hello": {
      const range = parseProtocolRange(data);
      if (!range) return { ok: false, error: "app.hello : plage de protocole invalide" };
      if (typeof data.token !== "string") return { ok: false, error: "app.hello : token invalide" };
      return { ok: true, command: { kind: "hello", ...range, token: data.token } };
    }
    case "app.pair": {
      const range = parseProtocolRange(data);
      if (!range) return { ok: false, error: "app.pair : plage de protocole invalide" };
      // Forme canonique stricte : c'est à l'app de normaliser la saisie.
      if (typeof data.code !== "string" || !PAIRING_CODE_PATTERN.test(data.code)) {
        return { ok: false, error: "app.pair : code invalide" };
      }
      return { ok: true, command: { kind: "pair", ...range, code: data.code } };
    }
    case "bridge.update":
      if (!isNonEmptyString(data.requestId) || data.requestId.length > MAX_UPDATE_REQUEST_ID) {
        return { ok: false, error: "bridge.update : requestId invalide" };
      }
      if (data.force !== undefined && typeof data.force !== "boolean") {
        return { ok: false, error: "bridge.update : force invalide" };
      }
      return {
        ok: true,
        command: { kind: "update", requestId: data.requestId, force: data.force === true },
      };
    case "projects.list":
      return { ok: true, command: { kind: "listProjects" } };
    case "models.check":
      return { ok: true, command: { kind: "checkModels" } };
    case "claude.check":
      return { ok: true, command: { kind: "checkClaudeSignIn" } };
    case "claude.login":
      return { ok: true, command: { kind: "startClaudeLogin" } };
    case "ceo.decide":
      return parseCeoDecide(data);
    case "ceo.message":
      return parseCeoMessage(data, raw);
    case "ceo.chat_cancel":
      return parseCeoChatCancel(data);
    case "agent.chat":
      return parseAgentChat(data, raw);
    case "agent.chat_cancel":
      return parseAgentChatCancel(data);
    case "task.assign":
    case "task.resume":
      return parseAssignment(data, data.type);
    case "task.pause":
      return parseTaskPause(data);
    case "agent.action_result":
      return parseAgentActionResult(data);
    case "agent.interrupt":
      if (!isNonEmptyString(data.agentId)) {
        return { ok: false, error: "agent.interrupt : agentId requis" };
      }
      return { ok: true, command: { kind: "interrupt", agentId: data.agentId } };
    case "task.message":
      return parseTaskMessage(data);
    case "tool.link": {
      const tool = parseToolRef(data.tool);
      if (!tool) return { ok: false, error: "tool.link : tool mal formé" };
      return { ok: true, command: { kind: "linkTool", tool } };
    }
    case "tools.check": {
      const tools = parseToolRefs(data.tools);
      if (!tools.ok) return { ok: false, error: `tools.check : ${tools.message}` };
      return { ok: true, command: { kind: "checkTools", tools: tools.tools } };
    }
    case "tools.discover":
      // Aucun champ lu : le site ne désigne aucun fichier. Le refus d'une connexion négociée en
      // dessous de la v16 est fait par le dispatcher.
      return { ok: true, command: { kind: "discoverTools" } };
    case "connectors.list":
      // `refresh` : `true` seulement (nouvelle lecture) ; toute autre valeur est refusée.
      if (data.refresh !== undefined && data.refresh !== true) {
        return { ok: false, error: "connectors.list : refresh invalide" };
      }
      return { ok: true, command: { kind: "listConnectors", refresh: data.refresh === true } };
    case "connector.add": {
      // Seul `requestId` adresse la réponse : illisible, pas de réponse possible (`error` seule).
      if (
        typeof data.requestId !== "string" ||
        !CLAUDE_CONNECTOR_REQUEST_ID_PATTERN.test(data.requestId)
      ) {
        return { ok: false, error: "connector.add : requestId invalide" };
      }
      return {
        ok: true,
        command: {
          kind: "addConnector",
          requestId: data.requestId,
          draft: pickConnectorDraft(data.connector),
        },
      };
    }
    case "connector.login":
      if (!isClaudeConnectorName(data.name)) {
        return { ok: false, error: "connector.login : name invalide" };
      }
      return { ok: true, command: { kind: "loginConnector", name: data.name } };
    case "connector.remove": {
      if (
        typeof data.requestId !== "string" ||
        !CLAUDE_CONNECTOR_REQUEST_ID_PATTERN.test(data.requestId)
      ) {
        return { ok: false, error: "connector.remove : requestId invalide" };
      }
      if (!isClaudeConnectorName(data.name)) {
        return { ok: false, error: "connector.remove : name invalide" };
      }
      return {
        ok: true,
        command: { kind: "removeConnector", requestId: data.requestId, name: data.name },
      };
    }
    case "connector.trust":
      if (!isClaudeConnectorName(data.name)) {
        return { ok: false, error: "connector.trust : name invalide" };
      }
      if (typeof data.trusted !== "boolean") {
        return { ok: false, error: "connector.trust : trusted invalide" };
      }
      return {
        ok: true,
        command: { kind: "trustConnector", name: data.name, trusted: data.trusted },
      };
    case "connectors.discover_claude_desktop":
      // Aucun champ : un champ inconnu est refusé. Le refus sous la v29 est fait par le dispatcher.
      if (Object.keys(data).length > 1) {
        return { ok: false, error: "connectors.discover_claude_desktop : champ inconnu" };
      }
      return { ok: true, command: { kind: "discoverClaudeDesktop" } };
    case "connector.import": {
      if (Object.keys(data).some((key) => !["type", "requestId", "entryId"].includes(key))) {
        return { ok: false, error: "connector.import : champ inconnu" };
      }
      if (
        typeof data.requestId !== "string" ||
        !CLAUDE_CONNECTOR_REQUEST_ID_PATTERN.test(data.requestId)
      ) {
        return { ok: false, error: "connector.import : requestId invalide" };
      }
      if (typeof data.entryId !== "string" || !CLAUDE_DESKTOP_ENTRY_ID_PATTERN.test(data.entryId)) {
        return { ok: false, error: "connector.import : entryId invalide" };
      }
      return {
        ok: true,
        command: {
          kind: "importDesktopConnector",
          requestId: data.requestId,
          entryId: data.entryId,
        },
      };
    }
    case "browser.watch":
    case "browser.unwatch":
    case "browser.stop":
    case "browser.takeover":
    case "browser.resume": {
      if (!isIdentifier(data.agentId)) {
        return { ok: false, error: `${data.type} : agentId requis` };
      }
      const action = data.type.slice("browser.".length) as BrowserAction;
      return { ok: true, command: { kind: "browser", action, agentId: data.agentId } };
    }
    case "deliverable.read":
    case "deliverable.reveal": {
      // Seul `requestId` est exigé ici (il adresse la réponse) ; le dossier et le chemin, valeurs non
      // fiables, sont validés et confinés par le cas d'usage (réponse `deliverable.failed`).
      if (
        typeof data.requestId !== "string" ||
        !DELIVERABLE_REQUEST_ID_PATTERN.test(data.requestId)
      ) {
        return { ok: false, error: `${data.type} : requestId invalide` };
      }
      const request: DeliverableRequest = {
        requestId: data.requestId,
        workingDirectory: typeof data.workingDirectory === "string" ? data.workingDirectory : "",
        path: typeof data.path === "string" ? data.path : "",
      };
      if (data.type === "deliverable.read" && data.mode !== undefined) {
        // `mode` absent = lecture brute ; toute autre valeur que celles du contrat est refusée plus loin.
        request.mode = isDeliverableReadMode(data.mode) ? data.mode : "invalid";
      }
      return {
        ok: true,
        command: {
          kind: data.type === "deliverable.read" ? "deliverableRead" : "deliverableReveal",
          request,
        },
      };
    }
    case "permission.response":
      if (!isNonEmptyString(data.requestId) || typeof data.allow !== "boolean") {
        return { ok: false, error: "permission.response : requestId et allow requis" };
      }
      if (data.message !== undefined && typeof data.message !== "string") {
        return { ok: false, error: "permission.response : message invalide" };
      }
      // « Toujours autoriser » (#207) : `true` seulement, et seulement avec un accord.
      if (data.alwaysAllow !== undefined && (data.alwaysAllow !== true || !data.allow)) {
        return {
          ok: false,
          error: "permission.response : alwaysAllow invalide",
          requestId: data.requestId,
        };
      }
      return {
        ok: true,
        command: {
          kind: "respond",
          requestId: data.requestId,
          allow: data.allow,
          ...(data.alwaysAllow === true ? { alwaysAllow: true as const } : {}),
          // Raison de refus : texte libre non fiable (coupé par le dispatcher) ; vide = absente.
          ...(data.message ? { message: data.message } : {}),
        },
      };
  }
}
