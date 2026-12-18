import {
  DEFAULT_MAX_LOOPS,
  MAX_AGENT_WORKFLOW_INPUT_BYTES,
  MAX_WORKFLOW_DESCRIPTION_LENGTH,
  MAX_WORKFLOW_STEPS,
  type AgentWorkflowContinuation,
  type AgentWorkflowCreation,
  type AgentWorkflowStart,
  type AgentWorkflowStep,
} from "@open-space/shared/domain";
import type { OrganisationContext } from "./organisation-context";
import { boundedText, inputBytes, isPlainObject, rawIdentifier } from "./raw-input";

/** `message` : texte du bridge (rendu au modèle), qui ne reprend jamais la valeur fournie. */
type Validation<A> = { ok: true; action: A } | { ok: false; message: string };

const refuse = (message: string): { ok: false; message: string } => ({ ok: false, message });

/** Les textes d'un brouillon ne sont bornés que par la taille de l'entrée : le serveur applique le reste. */
const NO_LIMIT = Number.MAX_SAFE_INTEGER;

/** Suite d'une étape : `{ kind: "end" }` ou `{ kind: "step", stepId }` ; `null` si mal formée. */
function parseContinuation(raw: unknown): AgentWorkflowContinuation | null {
  if (!isPlainObject(raw)) return null;
  if (raw.kind === "end") return { kind: "end" };
  if (raw.kind === "step") {
    const stepId = rawIdentifier(raw.stepId);
    return stepId === null ? null : { kind: "step", stepId };
  }
  return null;
}

function parseStep(
  raw: unknown,
  index: number,
  context: OrganisationContext,
): { ok: true; step: AgentWorkflowStep } | { ok: false; message: string } {
  const where = `étape ${index + 1}`;
  if (!isPlainObject(raw)) return refuse(`${where} : doit être un objet`);
  const id = rawIdentifier(raw.id);
  if (id === null) return refuse(`${where} : id absent ou invalide`);
  const title = boundedText(raw.title, NO_LIMIT, { keepNewlines: false, required: true });
  if (title === null) return refuse(`${where} : titre absent ou invalide`);
  const instructions = boundedText(raw.instructions, NO_LIMIT, {
    keepNewlines: true,
    required: true,
  });
  if (instructions === null) return refuse(`${where} : consignes absentes ou invalides`);
  const agentId = rawIdentifier(raw.agentId);
  if (agentId === null) return refuse(`${where} : agentId absent ou invalide`);
  if (!context.team.some((member) => member.agentId === agentId)) {
    return refuse(`${where} : l'agent choisi ne fait pas partie de l'équipe (voir list_team)`);
  }
  const base = { id, title, instructions, agentId };
  if (raw.type === "work") {
    const next = parseContinuation(raw.next);
    if (next === null) return refuse(`${where} : suite « next » absente ou mal formée`);
    return { ok: true, step: { ...base, type: "work", next } };
  }
  if (raw.type === "check") {
    const onOk = parseContinuation(raw.onOk);
    if (onOk === null) return refuse(`${where} : suite « onOk » absente ou mal formée`);
    const onKo = parseContinuation(raw.onKo);
    if (onKo === null) return refuse(`${where} : suite « onKo » absente ou mal formée`);
    return { ok: true, step: { ...base, type: "check", onOk, onKo } };
  }
  return refuse(`${where} : type inconnu (« work » ou « check »)`);
}

/**
 * Valide l'entrée brute (non fiable) de `create_workflow` : le bridge ne vérifie que la forme et la
 * taille (objet, au plus `MAX_AGENT_WORKFLOW_INPUT_BYTES`, 1 à `MAX_WORKFLOW_STEPS` étapes bien
 * typées, suites bien formées, `maxLoops` entier, agents dans l'équipe du contexte), neutralise les
 * textes, retire les champs superflus et complète `description` ("") et `maxLoops`. Les règles du
 * domaine des workflows (boucle contrôlée, bornes de `maxLoops`, longueurs…) sont celles du serveur,
 * qui rend son premier refus au modèle.
 */
export function validateAgentWorkflowCreation(
  raw: unknown,
  context: OrganisationContext,
): Validation<AgentWorkflowCreation> {
  if (!isPlainObject(raw)) return refuse("l'entrée n'est pas un objet");
  const bytes = inputBytes(raw);
  if (bytes === null || bytes > MAX_AGENT_WORKFLOW_INPUT_BYTES) {
    return refuse("entrée trop volumineuse");
  }
  const name = boundedText(raw.name, NO_LIMIT, { keepNewlines: false, required: true });
  if (name === null) return refuse("nom absent ou invalide");
  let description = "";
  if (raw.description !== undefined) {
    const text = boundedText(raw.description, MAX_WORKFLOW_DESCRIPTION_LENGTH, {
      keepNewlines: true,
      required: false,
    });
    if (text === null) {
      return refuse(
        `description invalide ou hors bornes (au plus ${MAX_WORKFLOW_DESCRIPTION_LENGTH} caractères)`,
      );
    }
    description = text;
  }
  const rawSteps = raw.steps;
  if (!Array.isArray(rawSteps) || rawSteps.length < 1 || rawSteps.length > MAX_WORKFLOW_STEPS) {
    return refuse(`étapes : une liste de 1 à ${MAX_WORKFLOW_STEPS} étapes est attendue`);
  }
  const steps: AgentWorkflowStep[] = [];
  for (const [index, rawStep] of rawSteps.entries()) {
    const parsed = parseStep(rawStep, index, context);
    if (!parsed.ok) return parsed;
    steps.push(parsed.step);
  }
  const startStepId = rawIdentifier(raw.startStepId);
  if (startStepId === null) return refuse("startStepId absent ou invalide");
  let maxLoops = DEFAULT_MAX_LOOPS;
  if (raw.maxLoops !== undefined) {
    if (typeof raw.maxLoops !== "number" || !Number.isInteger(raw.maxLoops)) {
      return refuse("maxLoops doit être un nombre entier");
    }
    maxLoops = raw.maxLoops;
  }
  const action: AgentWorkflowCreation = {
    kind: "create_workflow",
    name,
    description,
    steps,
    startStepId,
    maxLoops,
  };
  // La neutralisation allonge les textes (`[U+XXXX]`) : le serveur borne l'action telle qu'envoyée.
  const normalizedBytes = inputBytes(action);
  if (normalizedBytes === null || normalizedBytes > MAX_AGENT_WORKFLOW_INPUT_BYTES) {
    return refuse(
      "contenu trop volumineux une fois les caractères de contrôle neutralisés : retire-les ou raccourcis les textes",
    );
  }
  return { ok: true, action };
}

/**
 * Valide l'entrée brute (non fiable) de `start_workflow` : `workflowId` et `taskId` non vides et
 * bornés ; la cible ne peut pas être la tâche en cours de l'agent. L'appartenance du workflow au
 * catalogue n'est pas vérifiée (un workflow créé pendant la session est lançable) : le serveur juge.
 */
export function validateAgentWorkflowStart(
  raw: unknown,
  sourceTaskId: string,
): Validation<AgentWorkflowStart> {
  if (!isPlainObject(raw)) return refuse("l'entrée n'est pas un objet");
  const workflowId = rawIdentifier(raw.workflowId);
  if (workflowId === null) return refuse("workflowId absent ou invalide (voir list_workflows)");
  const taskId = rawIdentifier(raw.taskId);
  if (taskId === null) return refuse("taskId absent ou invalide");
  if (taskId === sourceTaskId) {
    return refuse("taskId ne peut pas être ta tâche en cours : cible une tâche que tu as créée");
  }
  return { ok: true, action: { kind: "start_workflow", workflowId, taskId } };
}
