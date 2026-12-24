import {
  DEFAULT_MAX_LOOPS,
  MAX_MAX_LOOPS,
  MAX_WORKFLOW_DESCRIPTION_LENGTH,
  MAX_WORKFLOW_STEPS,
  MIN_MAX_LOOPS,
  type Id,
} from "@open-space/shared/domain";
import type { Agent } from "./agent";
import type { AgentGroup } from "./agent-group";
import { isCeoAgent } from "./ceo";
import { MAX_NAME_LENGTH, type Creation } from "./entity";
import { conflict, invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";

// Workflow (#71, épopée #16) : un enchaînement d'étapes confiées à des agents, où le résultat d'un
// contrôle décide de la suite. Vocabulaire grand public : « workflow », « étape », « si c'est bon /
// si ce n'est pas bon » ; jamais « graphe », « nœud » ni « transition » (identifiants anglais :
// `check`, `onOk`, `onKo`). Domaine pur : aucun accès technique, les invariants sont portés ici.

// Les invariants que le bridge applique aussi (étapes, tours, description) vivent dans le noyau
// partagé : ils sont réexportés ici, jamais redéclarés.
export {
  DEFAULT_MAX_LOOPS,
  MAX_MAX_LOOPS,
  MAX_WORKFLOW_DESCRIPTION_LENGTH,
  MAX_WORKFLOW_STEPS,
  MIN_MAX_LOOPS,
};
export const MAX_STEP_TITLE_LENGTH = 80;
export const MAX_STEP_INSTRUCTIONS_LENGTH = 4000;
const STEP_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;

/** Suite d'une étape : une autre étape, ou « Terminer ». */
export type Continuation =
  { readonly kind: "end" } | { readonly kind: "step"; readonly stepId: string };

export const END: Continuation = { kind: "end" };
export const thenStep = (stepId: string): Continuation => ({ kind: "step", stepId });

interface StepBase {
  /** Identifiant propre au workflow (les suites s'y réfèrent). */
  readonly id: string;
  readonly title: string;
  /** Consignes de l'étape : le prompt, combiné plus tard à la tâche. */
  readonly instructions: string;
  /**
   * Agent de l'entreprise qui tient l'étape. Nul seulement pour un workflow par défaut (générique) ou
   * une étape dont il reste à choisir l'agent (copie d'un workflow par défaut, ancien workflow à rôle) :
   * un workflow de l'entreprise ne s'enregistre qu'avec un agent ou un groupe par étape.
   */
  readonly agentId: string | null;
  /**
   * Groupe qui tient l'étape à la place d'un agent (#417) : l'agent est choisi parmi ses membres quand
   * l'étape démarre. Absent des étapes d'agent, qui gardent leur forme d'avant.
   */
  readonly groupId?: string | null;
}

/** Étape de travail : une seule suite. */
export interface WorkStep extends StepBase {
  readonly type: "work";
  readonly next: Continuation;
}

/** Étape de contrôle : une suite si c'est bon, une autre si ce n'est pas bon. */
export interface CheckStep extends StepBase {
  readonly type: "check";
  readonly onOk: Continuation;
  readonly onKo: Continuation;
}

export type WorkflowStep = WorkStep | CheckStep;

export type WorkflowOrigin = "builtin" | "custom";

/** Ce que l'utilisateur écrit (création) ou change (modification). */
export interface WorkflowDraft {
  readonly name: string;
  readonly description: string;
  readonly steps: readonly WorkflowStep[];
  readonly startStepId: string;
  /** Nombre maximal de tours d'une boucle de correction (1 à 10) ; au-delà, décision humaine. */
  readonly maxLoops: number;
}

/**
 * Trace de l'agent qui a créé un workflow (#213) : l'agent, la tâche source (pendant laquelle il l'a
 * créé ; peut avoir été supprimée depuis) et la demande (`requestId`, clé d'idempotence).
 */
export interface WorkflowCreatedByAgent {
  readonly agentId: Id;
  readonly sourceTaskId: Id;
  readonly requestId: string;
}

export interface Workflow extends WorkflowDraft {
  readonly id: Id;
  /** `builtin` : workflow par défaut du code (non modifiable, dates à 0) ; `custom` : de l'entreprise. */
  readonly origin: WorkflowOrigin;
  /** Agent qui l'a créé pendant une tâche (#213) ; `null` : créé par l'utilisateur, copié ou par défaut. */
  readonly createdByAgent: WorkflowCreatedByAgent | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** L'agent existe-t-il dans l'entreprise (embauché, pas le CEO) ? (`workflowAgentChecker`) */
export type AgentCheck = (agentId: string) => boolean;

/** Un agent peut tenir une étape s'il est embauché dans l'entreprise : le CEO n'en tient pas. */
export function workflowAgentChecker(agents: readonly Pick<Agent, "id" | "kind">[]): AgentCheck {
  const hired = new Set(agents.filter((agent) => !isCeoAgent(agent)).map((agent) => agent.id));
  return (agentId) => hired.has(agentId);
}

/** Le groupe existe-t-il encore dans l'entreprise ? (`workflowGroupChecker`) */
export type GroupCheck = (groupId: string) => boolean;

export function workflowGroupChecker(groups: readonly Pick<AgentGroup, "id">[]): GroupCheck {
  const known = new Set(groups.map((group) => group.id));
  return (groupId) => known.has(groupId);
}

const NO_GROUP: GroupCheck = () => false;

/** L'étape est-elle confiée à un groupe ? */
export const groupOfStep = (step: Pick<WorkflowStep, "groupId">): Id | null => step.groupId ?? null;

/**
 * Étapes d'un workflow de l'entreprise à réparer : leur agent a été renvoyé, leur groupe supprimé, ou
 * personne n'a encore été choisi.
 * Calcul pur (rien n'est stocké) ; un workflow par défaut est générique, jamais « à réparer ».
 */
export function stepsToRepair(
  workflow: Pick<Workflow, "origin" | "steps">,
  isAgent: AgentCheck,
  isGroup: GroupCheck = NO_GROUP,
): number[] {
  if (workflow.origin === "builtin") return [];
  return workflow.steps.flatMap((step, index) => {
    const groupId = groupOfStep(step);
    const held =
      groupId === null ? step.agentId !== null && isAgent(step.agentId) : isGroup(groupId);
    return held ? [] : [index];
  });
}

type Failure = Result<never, OrganisationError>;

const label = (step: WorkflowStep, index: number) => step.title.trim() || `étape ${index + 1}`;

export function checkWorkflowName(raw: string): Result<string, OrganisationError> {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (name.length < 1 || name.length > MAX_NAME_LENGTH) {
    return invalid("name", `Le nom doit contenir de 1 à ${MAX_NAME_LENGTH} caractères.`);
  }
  return ok(name);
}

function readContinuation(
  raw: unknown,
  field: string,
  stepLabel: string,
  stepIds: ReadonlySet<string>,
): Result<Continuation, OrganisationError> {
  const value = raw as { kind?: unknown; stepId?: unknown } | null | undefined;
  if (value?.kind === "end") return ok(END);
  if (value?.kind === "step" && typeof value.stepId === "string") {
    if (!stepIds.has(value.stepId)) {
      return invalid(field, `La suite de « ${stepLabel} » n'existe pas dans ce workflow.`);
    }
    return ok(thenStep(value.stepId));
  }
  return invalid(field, `Choisissez la suite de « ${stepLabel} » (une étape ou « Terminer »).`);
}

/** Forme et textes d'une étape (sans les suites, qui exigent de connaître toutes les étapes). */
function checkStepFields(
  raw: WorkflowStep,
  index: number,
  isAgent: AgentCheck,
  isGroup: GroupCheck,
): Result<
  Pick<WorkflowStep, "id" | "title" | "instructions" | "agentId" | "groupId" | "type">,
  OrganisationError
> {
  const at = (field: string) => `steps.${index}.${field}`;
  if (typeof raw.id !== "string" || !STEP_ID_PATTERN.test(raw.id)) {
    return invalid(
      at("id"),
      "L'identifiant d'une étape contient de 1 à 40 lettres, chiffres, tirets ou soulignés.",
    );
  }
  if (raw.type !== "work" && raw.type !== "check") {
    return invalid(at("type"), "Le type d'une étape est « travail » ou « contrôle ».");
  }
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (title.length < 1 || title.length > MAX_STEP_TITLE_LENGTH) {
    return invalid(
      at("title"),
      `Le titre d'une étape doit contenir de 1 à ${MAX_STEP_TITLE_LENGTH} caractères.`,
    );
  }
  const instructions = typeof raw.instructions === "string" ? raw.instructions.trim() : "";
  if (instructions.length < 1 || instructions.length > MAX_STEP_INSTRUCTIONS_LENGTH) {
    return invalid(
      at("instructions"),
      `Les consignes de « ${title} » doivent contenir de 1 à ${MAX_STEP_INSTRUCTIONS_LENGTH} caractères.`,
    );
  }
  // Une erreur de destinataire, agent ou groupe, désigne toujours `agentId` : un seul choix à l'écran.
  if (typeof raw.groupId === "string") {
    if (raw.agentId !== null) {
      return invalid(
        at("agentId"),
        `« ${title} » se confie à un agent ou un groupe, pas aux deux.`,
      );
    }
    if (!isGroup(raw.groupId)) {
      return invalid(at("agentId"), `Groupe supprimé : choisissez-en un autre pour « ${title} ».`);
    }
    return ok({
      id: raw.id,
      type: raw.type,
      title,
      instructions,
      agentId: null,
      groupId: raw.groupId,
    });
  }
  if (typeof raw.agentId !== "string") {
    return invalid(at("agentId"), `Choisissez un destinataire pour « ${title} ».`);
  }
  if (!isAgent(raw.agentId)) {
    return invalid(at("agentId"), `Agent renvoyé : choisissez-en un autre pour « ${title} ».`);
  }
  return ok({ id: raw.id, type: raw.type, title, instructions, agentId: raw.agentId });
}

/** Les étapes atteignables depuis `start` (parcours en largeur). */
function reachableFrom(steps: readonly WorkflowStep[], start: string): Set<string> {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const step = byId.get(queue.shift() as string);
    if (!step) continue;
    for (const next of successors(step)) {
      if (next.kind === "step" && !seen.has(next.stepId)) {
        seen.add(next.stepId);
        queue.push(next.stepId);
      }
    }
  }
  return seen;
}

const successors = (step: WorkflowStep): Continuation[] =>
  step.type === "work" ? [step.next] : [step.onOk, step.onKo];

/**
 * Une boucle (cycle) doit passer par une étape de contrôle : sinon le workflow tournerait sans
 * jamais rien vérifier. Revient à chercher un cycle parmi les seules étapes de travail.
 */
function findLoopWithoutCheck(steps: readonly WorkflowStep[]): WorkStep | null {
  const work = new Map(
    steps.filter((step): step is WorkStep => step.type === "work").map((s) => [s.id, s]),
  );
  const state = new Map<string, "visiting" | "done">();
  const visit = (step: WorkStep): WorkStep | null => {
    state.set(step.id, "visiting");
    const next = step.next.kind === "step" ? work.get(step.next.stepId) : undefined;
    if (next) {
      const status = state.get(next.id);
      if (status === "visiting") return next;
      if (status === undefined) {
        const found = visit(next);
        if (found) return found;
      }
    }
    state.set(step.id, "done");
    return null;
  };
  for (const step of work.values()) {
    if (state.has(step.id)) continue;
    const found = visit(step);
    if (found) return found;
  }
  return null;
}

/**
 * Invariants d'un workflow : au moins une étape (20 au plus), étapes bien formées, départ défini,
 * suites existantes, aucune étape inaccessible, toute boucle passe par un contrôle, limite de tours
 * entre 1 et 10. Renvoie le brouillon normalisé (textes rognés, champs inconnus écartés).
 */
export function checkWorkflowDraft(
  draft: WorkflowDraft,
  isAgent: AgentCheck,
  isGroup: GroupCheck = NO_GROUP,
): Result<WorkflowDraft, OrganisationError> {
  const name = checkWorkflowName(draft.name);
  if (!name.ok) return name;
  const description = typeof draft.description === "string" ? draft.description.trim() : "";
  if (description.length > MAX_WORKFLOW_DESCRIPTION_LENGTH) {
    return invalid(
      "description",
      `La description ne peut pas dépasser ${MAX_WORKFLOW_DESCRIPTION_LENGTH} caractères.`,
    );
  }
  if (!Array.isArray(draft.steps) || draft.steps.length < 1) {
    return invalid("steps", "Un workflow contient au moins une étape.");
  }
  if (draft.steps.length > MAX_WORKFLOW_STEPS) {
    return invalid("steps", `Un workflow contient au plus ${MAX_WORKFLOW_STEPS} étapes.`);
  }

  const ids = new Set<string>();
  const fields: Array<ReturnType<typeof checkStepFields> & { ok: true }> = [];
  for (const [index, raw] of draft.steps.entries()) {
    const checked = checkStepFields(raw, index, isAgent, isGroup);
    if (!checked.ok) return checked;
    if (ids.has(checked.value.id)) {
      return invalid(`steps.${index}.id`, `Deux étapes portent le même identifiant.`);
    }
    ids.add(checked.value.id);
    fields.push(checked);
  }

  if (typeof draft.startStepId !== "string" || !ids.has(draft.startStepId)) {
    return invalid("startStepId", "Choisissez l'étape de départ parmi les étapes du workflow.");
  }

  const steps: WorkflowStep[] = [];
  for (const [index, raw] of draft.steps.entries()) {
    const base = (fields[index] as { value: Omit<WorkflowStep, "next" | "onOk" | "onKo"> }).value;
    const stepLabel = label(raw, index);
    const read = (key: "next" | "onOk" | "onKo") =>
      readContinuation(
        (raw as unknown as Record<string, unknown>)[key],
        `steps.${index}.${key}`,
        stepLabel,
        ids,
      );
    if (base.type === "work") {
      const next = read("next");
      if (!next.ok) return next;
      steps.push({ ...base, type: "work", next: next.value });
    } else {
      const onOk = read("onOk");
      if (!onOk.ok) return onOk;
      const onKo = read("onKo");
      if (!onKo.ok) return onKo;
      steps.push({ ...base, type: "check", onOk: onOk.value, onKo: onKo.value });
    }
  }

  const reachable = reachableFrom(steps, draft.startStepId);
  const lost = steps.findIndex((step) => !reachable.has(step.id));
  if (lost >= 0) {
    return invalid(
      `steps.${lost}`,
      `L'étape « ${label(steps[lost] as WorkflowStep, lost)} » n'est jamais atteinte depuis l'étape de départ.`,
    );
  }

  const loop = findLoopWithoutCheck(steps);
  if (loop) {
    // Le champ désigne l'étape de la boucle : l'éditeur y affiche le message.
    return invalid(
      `steps.${steps.findIndex((step) => step.id === loop.id)}`,
      `L'étape « ${loop.title} » fait partie d'une boucle sans contrôle : ajoutez une étape de contrôle dans la boucle.`,
    );
  }

  if (
    !Number.isInteger(draft.maxLoops) ||
    draft.maxLoops < MIN_MAX_LOOPS ||
    draft.maxLoops > MAX_MAX_LOOPS
  ) {
    return invalid(
      "maxLoops",
      `Le nombre maximal de tours doit être un entier entre ${MIN_MAX_LOOPS} et ${MAX_MAX_LOOPS}.`,
    );
  }

  return ok({
    name: name.value,
    description,
    steps,
    startStepId: draft.startStepId,
    maxLoops: draft.maxLoops,
  });
}

export function createWorkflow(
  { id, now }: Creation,
  draft: WorkflowDraft,
  isAgent: AgentCheck,
  isGroup?: GroupCheck,
): Result<Workflow, OrganisationError> {
  const checked = checkWorkflowDraft(draft, isAgent, isGroup);
  if (!checked.ok) return checked;
  return ok({
    ...checked.value,
    id,
    origin: "custom",
    createdByAgent: null,
    createdAt: now,
    updatedAt: now,
  });
}

const builtinRefused = (): Failure =>
  conflict(
    "workflow_builtin",
    "Un workflow par défaut ne peut pas être modifié ni supprimé : dupliquez-le pour l'adapter.",
  );

/** Modifie un workflow personnel : les changements sont fusionnés puis l'ensemble est revalidé. */
export function reviseWorkflow(
  workflow: Workflow,
  changes: Partial<WorkflowDraft>,
  now: number,
  isAgent: AgentCheck,
  isGroup?: GroupCheck,
): Result<Workflow, OrganisationError> {
  if (workflow.origin === "builtin") return builtinRefused();
  const checked = checkWorkflowDraft({ ...workflow, ...changes }, isAgent, isGroup);
  if (!checked.ok) return checked;
  return ok({ ...workflow, ...checked.value, updatedAt: now });
}

/** Un workflow par défaut ne se supprime pas. */
export function ensureWorkflowDeletable(workflow: Workflow): Result<Workflow, OrganisationError> {
  return workflow.origin === "builtin" ? builtinRefused() : ok(workflow);
}

const COPY_SUFFIX = " (copie)";

function copyName(name: string): string {
  let head = name.slice(0, MAX_NAME_LENGTH - COPY_SUFFIX.length);
  // Ne coupe jamais une paire de substitution (emoji) en deux.
  if (/[\uD800-\uDBFF]$/.test(head)) head = head.slice(0, -1);
  return `${head.trimEnd()}${COPY_SUFFIX}`;
}

/**
 * Copie d'un workflow (par défaut ou personnel) en workflow personnel modifiable. `name` doit avoir
 * été validé par l'appelant (`checkWorkflowName`) ; sans nom, « <nom> (copie) ».
 */
export function duplicateWorkflow(
  source: Workflow,
  { id, now }: Creation,
  name?: string,
): Workflow {
  return {
    id,
    origin: "custom",
    // Une copie est l'œuvre de l'utilisateur : la trace de l'agent ne la suit pas.
    createdByAgent: null,
    name: name?.trim() || copyName(source.name),
    description: source.description,
    steps: structuredClone(source.steps) as WorkflowStep[],
    startStepId: source.startStepId,
    maxLoops: source.maxLoops,
    createdAt: now,
    updatedAt: now,
  };
}
