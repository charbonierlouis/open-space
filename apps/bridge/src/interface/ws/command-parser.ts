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
  CEO_REQUEST_ID_PATTERN,
  DELIVERABLE_READ_MODES,
  MAX_BROWSER_ALLOWED_DOMAINS,
  MAX_BROWSER_DOMAIN_LENGTH,
  MODEL_ID_PATTERN,
  PAIRING_CODE_PATTERN,
  DEFAULT_STEP_KIND,
  STEP_KINDS,
  type StepKind,
  TOOL_NAME_PATTERN,
  DISCOVERY_ENTRY_ID_PATTERN,
  MAX_STORED_SECRETS_ENTRIES,
  MAX_TOOL_ID_LENGTH,
  TOOL_SECRETS_REQUEST_ID_PATTERN,
  type Id,
  type ToolApprovalPolicy,
} from "@open-space/shared/domain";
import type { AssignTaskCommand } from "../../application/assign-task";
import type { DeliverableRequest } from "../../application/resolve-deliverable-target";
import type { BrowserPolicy } from "../../domain/browser/browser-policy";
import type { CeoRequest, CeoTeamMember } from "../../domain/ceo/ceo-request";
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
  | { kind: "assign"; command: AssignTaskCommand }
  | { kind: "interrupt"; agentId: Id }
  | { kind: "respond"; requestId: Id; allow: boolean; message?: string }
  /** Demande de liaison d'un outil : jamais un accord (l'utilisateur décide dans le terminal). */
  | { kind: "linkTool"; tool: ToolRef }
  | { kind: "checkTools"; tools: ToolRef[] }
  /** Connecteurs et plugins déjà installés dans Claude (#148) : aucun champ lu. */
  | { kind: "discoverTools" }
  /** Ranger les secrets d'entrées importées dans le coffre local (#148) : le bridge relit la source. */
  | { kind: "storeToolSecrets"; requestId: Id; entries: Array<{ entryId: string; toolId: string }> }
  /** Modèles accessibles au compte (#125) : aucun champ lu. */
  | { kind: "checkModels" }
  | { kind: "checkClaudeSignIn" }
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
   * demande visée (`tools.store_secrets`), lorsqu'elle est lisible.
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
function parseSessionSpec(value: unknown, workingDirectory: string): SessionSpec | null {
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
  return {
    agentId: id,
    systemPrompt,
    model,
    allowedTools: [...allowedTools],
    toolApproval,
    workingDirectory,
  };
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

/**
 * `tools.store_secrets` (#148) : `requestId` lisible, de 1 à `MAX_STORED_SECRETS_ENTRIES` couples
 * `entryId` → `toolId`, `entryId` conformes à `DISCOVERY_ENTRY_ID_PATTERN` et sans doublon. Le
 * `toolId` n'est pas jugé ici (`invalid_tool_id` pour ce couple, par le cas d'usage). Champs
 * superflus retirés.
 */
function parseStoreSecrets(data: Record<string, unknown>): ParseResult {
  const { requestId, entries } = data;
  if (typeof requestId !== "string" || !TOOL_SECRETS_REQUEST_ID_PATTERN.test(requestId)) {
    return { ok: false, error: "tools.store_secrets : requestId invalide" };
  }
  const refuse = (message: string): ParseResult => ({
    ok: false,
    error: `tools.store_secrets : ${message}`,
    requestId,
  });
  if (
    !Array.isArray(entries) ||
    entries.length < 1 ||
    entries.length > MAX_STORED_SECRETS_ENTRIES
  ) {
    return refuse(`de 1 à ${MAX_STORED_SECRETS_ENTRIES} couples attendus`);
  }
  const pairs: Array<{ entryId: string; toolId: string }> = [];
  for (const raw of entries as unknown[]) {
    if (!isRecord(raw)) return refuse("couple mal formé");
    const { entryId, toolId } = raw;
    if (
      typeof entryId !== "string" ||
      !DISCOVERY_ENTRY_ID_PATTERN.test(entryId) ||
      typeof toolId !== "string" ||
      toolId.length > MAX_TOOL_ID_LENGTH
    ) {
      return refuse("couple mal formé");
    }
    pairs.push({ entryId, toolId });
  }
  if (new Set(pairs.map((pair) => pair.entryId)).size !== pairs.length) {
    return refuse("entryId en double");
  }
  return { ok: true, command: { kind: "storeToolSecrets", requestId, entries: pairs } };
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
    case "ceo.decide":
      return parseCeoDecide(data);
    case "ceo.message":
    case "ceo.chat_cancel":
      // TODO(#126) : discussion avec le CEO (protocole v17) pas encore servie par le bridge ; refus
      // explicite, aucune session, jusqu'à la validation du contrat et au cas d'usage.
      return { ok: false, error: `${data.type} : discussion avec le CEO non prise en charge` };
    case "task.assign": {
      // Validation de forme uniquement : le confinement de workingDirectory à la racine
      // autorisée est fait au moment de l'exécution (voir le contrat dans protocol.ts).
      const spec = isNonEmptyString(data.workingDirectory)
        ? parseSessionSpec(data.agent, data.workingDirectory)
        : null;
      // `attemptId` est une valeur non fiable renvoyée à l'app : forme stricte exigée.
      if (isNonEmptyString(data.taskId) && !isAttemptId(data.attemptId)) {
        return {
          ok: false,
          error: "task.assign : attemptId requis (1 à 64 caractères : lettres, chiffres, _ et -)",
          taskId: data.taskId,
        };
      }
      // `stepKind` absent = étape de travail ; présent mais inconnu : refus, aucune session.
      if (
        isNonEmptyString(data.taskId) &&
        data.stepKind !== undefined &&
        !isStepKind(data.stepKind)
      ) {
        return {
          ok: false,
          error: `task.assign : stepKind invalide (attendu : ${STEP_KINDS.join(" ou ")})`,
          taskId: data.taskId,
        };
      }
      // `tools` absent = aucun outil externe ; liste mal formée : refus, aucune session.
      const tools = data.tools === undefined ? undefined : parseToolRefs(data.tools);
      if (isNonEmptyString(data.taskId) && tools && !tools.ok) {
        return { ok: false, error: `task.assign : ${tools.message}`, taskId: data.taskId };
      }
      // Politique du navigateur : absente = sans restriction de domaine ; mal formée : refus.
      const browser = parseBrowserPolicy(data.browser);
      if (isNonEmptyString(data.taskId) && !browser.ok) {
        return { ok: false, error: `task.assign : ${browser.message}`, taskId: data.taskId };
      }
      if (
        !isNonEmptyString(data.taskId) ||
        !isAttemptId(data.attemptId) ||
        !spec ||
        !isNonEmptyString(data.prompt)
      ) {
        return {
          ok: false,
          error: "task.assign : taskId, agent, workingDirectory et prompt requis",
        };
      }
      return {
        ok: true,
        command: {
          kind: "assign",
          command: {
            taskId: data.taskId,
            attemptId: data.attemptId,
            prompt: data.prompt,
            spec,
            stepKind: isStepKind(data.stepKind) ? data.stepKind : DEFAULT_STEP_KIND,
            ...(tools?.ok ? { tools: tools.tools } : {}),
            ...(browser.ok && browser.policy ? { browser: browser.policy } : {}),
          },
        },
      };
    }
    case "agent.interrupt":
      if (!isNonEmptyString(data.agentId)) {
        return { ok: false, error: "agent.interrupt : agentId requis" };
      }
      return { ok: true, command: { kind: "interrupt", agentId: data.agentId } };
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
    case "tools.store_secrets":
      return parseStoreSecrets(data);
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
      return {
        ok: true,
        command: {
          kind: "respond",
          requestId: data.requestId,
          allow: data.allow,
          // Raison de refus : texte libre non fiable (coupé par le dispatcher) ; vide = absente.
          ...(data.message ? { message: data.message } : {}),
        },
      };
  }
}
