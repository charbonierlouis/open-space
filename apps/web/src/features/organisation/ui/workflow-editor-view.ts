import type { Agent } from "../domain/agent";
import type { AgentGroup } from "../domain/agent-group";
import type { Office } from "../domain/office";
import {
  DEFAULT_MAX_LOOPS,
  END,
  MAX_WORKFLOW_STEPS,
  checkWorkflowDraft,
  thenStep,
  duplicateWorkflow,
  groupOfStep,
  type AgentCheck,
  type Continuation,
  type GroupCheck,
  type Workflow,
  type WorkflowDraft,
  type WorkflowStep,
} from "../domain/workflow";

// Modèle de vue de l'éditeur de workflow (#74) : pur, sans React ni navigateur. Les règles de
// cohérence sont celles du domaine (`checkWorkflowDraft`), jamais redites ici ; ce module ne fait
// que construire le brouillon par petits gestes (ajouter, supprimer, réordonner…) et placer chaque
// erreur du domaine sur l'étape concernée. L'étape de départ est toujours la première étape.

export interface EditorForm {
  readonly name: string;
  readonly description: string;
  readonly steps: readonly WorkflowStep[];
  readonly maxLoops: number;
}

export type StepType = WorkflowStep["type"];
export type ContinuationKey = "next" | "onOk" | "onKo";

/** Une étape neuve n'a pas encore d'agent : il se choisit dans la liste des agents de l'entreprise. */
export const emptyStep = (id: string, type: StepType): WorkflowStep =>
  type === "work"
    ? { id, type, title: "", instructions: "", agentId: null, next: END }
    : { id, type, title: "", instructions: "", agentId: null, onOk: END, onKo: END };

export const emptyEditor = (): EditorForm => ({
  name: "",
  description: "",
  steps: [emptyStep("step-1", "work")],
  maxLoops: DEFAULT_MAX_LOOPS,
});

/** Brouillon à envoyer : l'étape de départ est la première. */
export const toDraft = (form: EditorForm): WorkflowDraft => ({
  name: form.name,
  description: form.description,
  steps: form.steps,
  startStepId: form.steps[0]?.id ?? "",
  maxLoops: form.maxLoops,
});

/** Modifier un workflow : l'étape de départ passe en premier, les autres gardent leur ordre. */
export function editorFromWorkflow(workflow: Workflow): EditorForm {
  const start = workflow.steps.find((step) => step.id === workflow.startStepId);
  const rest = workflow.steps.filter((step) => step !== start);
  return {
    name: workflow.name,
    description: workflow.description,
    steps: start ? [start, ...rest] : workflow.steps,
    maxLoops: workflow.maxLoops,
  };
}

/**
 * « Dupliquer » : une copie à compléter, ouverte dans l'éditeur sans rien enregistrer. Un workflow par
 * défaut n'a pas d'agent (un à choisir par étape) ; un workflow de l'entreprise garde les siens.
 */
export const duplicateEditor = (workflow: Workflow): EditorForm =>
  editorFromWorkflow(duplicateWorkflow(workflow, { id: "copie", now: 0 }));

// --- Gestes -------------------------------------------------------------------------------------

function freeStepId(steps: readonly WorkflowStep[]): string {
  const used = new Set(steps.map((step) => step.id));
  let n = 1;
  while (used.has(`step-${n}`)) n += 1;
  return `step-${n}`;
}

const pointsTo = (continuation: Continuation, stepId: string) =>
  continuation.kind === "step" && continuation.stepId === stepId;

/** Ajoute une étape à la fin ; la suite « bonne » de l'ancienne dernière étape, si elle terminait, y mène. */
export function addStep(form: EditorForm, type: StepType): EditorForm {
  const added = emptyStep(freeStepId(form.steps), type);
  const last = form.steps.at(-1);
  const chained = form.steps.map((step): WorkflowStep => {
    if (step !== last) return step;
    if (step.type === "work" && step.next.kind === "end")
      return { ...step, next: thenStep(added.id) };
    if (step.type === "check" && step.onOk.kind === "end") {
      return { ...step, onOk: thenStep(added.id) };
    }
    return step;
  });
  return { ...form, steps: [...chained, added] };
}

/** Supprime une étape ; toute suite qui y menait revient à « Terminer » (le domaine dira le reste). */
export function removeStep(form: EditorForm, index: number): EditorForm {
  const removed = form.steps[index];
  if (!removed) return form;
  const steps = form.steps
    .filter((step) => step !== removed)
    .map((step): WorkflowStep => {
      if (step.type === "work") {
        return pointsTo(step.next, removed.id) ? { ...step, next: END } : step;
      }
      if (!pointsTo(step.onOk, removed.id) && !pointsTo(step.onKo, removed.id)) return step;
      return {
        ...step,
        onOk: pointsTo(step.onOk, removed.id) ? END : step.onOk,
        onKo: pointsTo(step.onKo, removed.id) ? END : step.onKo,
      };
    });
  return { ...form, steps };
}

export function moveStep(form: EditorForm, index: number, direction: "up" | "down"): EditorForm {
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || index >= form.steps.length || target < 0 || target >= form.steps.length) {
    return form;
  }
  const steps = [...form.steps];
  [steps[index], steps[target]] = [steps[target] as WorkflowStep, steps[index] as WorkflowStep];
  return { ...form, steps };
}

export function updateStep(
  form: EditorForm,
  index: number,
  patch: Partial<Pick<WorkflowStep, "title" | "instructions" | "agentId" | "groupId">>,
): EditorForm {
  return {
    ...form,
    steps: form.steps.map((step, i) => (i === index ? { ...step, ...patch } : step)),
  };
}

/** `choice` : « end » (Terminer) ou l'identifiant d'une étape. */
export function setContinuation(
  form: EditorForm,
  index: number,
  key: ContinuationKey,
  choice: string,
): EditorForm {
  const step = form.steps[index];
  if (!step || continuationFields(step).every((field) => field.key !== key)) return form;
  const value = choice === "end" ? END : thenStep(choice);
  return {
    ...form,
    steps: form.steps.map((other, i) =>
      i === index ? ({ ...other, [key]: value } as WorkflowStep) : other,
    ),
  };
}

export const canRemoveStep = (form: EditorForm): boolean => form.steps.length > 1;
export const canAddStep = (form: EditorForm): boolean => form.steps.length < MAX_WORKFLOW_STEPS;

/** Après une suppression : l'étape qui prend la place (sinon la précédente), ou « Ajouter » s'il n'en reste plus. */
export function focusAfterRemove(
  countBefore: number,
  index: number,
): { kind: "step"; index: number } | { kind: "add" } {
  const remaining = countBefore - 1;
  return remaining === 0
    ? { kind: "add" }
    : { kind: "step", index: Math.min(index, remaining - 1) };
}

/** Après Monter / Descendre : l'étape déplacée garde le focus ; à une extrémité, le bouton opposé (l'autre est désactivé). */
export function focusAfterMove(
  count: number,
  index: number,
  direction: "up" | "down",
): { index: number; control: "up" | "down" } {
  const target = direction === "up" ? index - 1 : index + 1;
  const atEdge = target === 0 || target === count - 1;
  const opposite = direction === "up" ? "down" : "up";
  return { index: target, control: atEdge ? opposite : direction };
}

export const setMaxLoops = (form: EditorForm, maxLoops: number): EditorForm => ({
  ...form,
  maxLoops,
});

// --- Libellés -----------------------------------------------------------------------------------

export function continuationFields(step: WorkflowStep): { key: ContinuationKey; label: string }[] {
  return step.type === "work"
    ? [{ key: "next", label: "Ensuite →" }]
    : [
        { key: "onOk", label: "Si c'est bon →" },
        { key: "onKo", label: "Si ce n'est pas bon →" },
      ];
}

/** Valeur du choix d'une suite d'une étape : « end » ou l'identifiant de l'étape visée. */
export function continuationChoice(step: WorkflowStep, key: ContinuationKey): string {
  const continuation =
    step.type === "work" ? (key === "next" ? step.next : END) : key === "next" ? END : step[key];
  return continuation.kind === "end" ? "end" : continuation.stepId;
}

export function continuationOptions(
  form: EditorForm,
  index: number,
): { value: string; label: string }[] {
  const others = form.steps.flatMap((step, i) =>
    i === index
      ? []
      : [{ value: step.id, label: `Étape ${i + 1} · ${step.title.trim() || "sans titre"}` }],
  );
  return [{ value: "end", label: "Terminer" }, ...others];
}

export const stepHeading = (form: EditorForm, index: number): string =>
  `Étape ${index + 1} · ${form.steps[index]?.type === "check" ? "Contrôle" : "Travail"}`;

// --- Agents -------------------------------------------------------------------------------------

/** Un agent de l'entreprise, tel que l'éditeur le propose pour tenir une étape. */
export interface AgentChoice {
  readonly id: string;
  readonly name: string;
  readonly jobTitle: string;
  /** Nom du bureau ; nul : l'agent n'est dans aucun bureau. */
  readonly officeName: string | null;
  readonly kind: "agent" | "ceo";
}

/** Les agents de l'entreprise avec le nom de leur bureau (nul sans bureau). */
export const agentChoices = (
  agents: readonly Pick<Agent, "id" | "name" | "role" | "officeId" | "kind">[],
  offices: readonly Pick<Office, "id" | "name">[],
): AgentChoice[] =>
  agents.map((agent) => ({
    id: agent.id,
    name: agent.name,
    jobTitle: agent.role,
    officeName: offices.find((office) => office.id === agent.officeId)?.name ?? null,
    kind: agent.kind === "ceo" ? "ceo" : "agent",
  }));

/** Un groupe de l'entreprise, tel que l'éditeur le propose (#418) ; son nom de bureau le situe. */
type GroupChoice = Pick<AgentGroup, "id" | "name" | "officeId" | "memberIds">;

/** Le destinataire d'une étape tel que la liste le désigne : un agent (son identifiant) ou un groupe. */
const GROUP_PREFIX = "group:";
export function holderValue(step: Pick<WorkflowStep, "agentId" | "groupId">): string | null {
  const groupId = groupOfStep(step);
  return groupId === null ? step.agentId : `${GROUP_PREFIX}${groupId}`;
}

/** Confie l'étape à un agent ou à un groupe : l'un remplace l'autre. */
export const setHolder = (form: EditorForm, index: number, value: string): EditorForm =>
  updateStep(
    form,
    index,
    value.startsWith(GROUP_PREFIX)
      ? { agentId: null, groupId: value.slice(GROUP_PREFIX.length) }
      : { agentId: value, groupId: null },
  );

/** Les groupes proposés, avec leur effectif ; un groupe vide se choisit, mais le lancement attendra un membre. */
export const groupOptions = (
  groups: readonly GroupChoice[],
  offices: readonly Pick<Office, "id" | "name">[],
): AgentOption[] =>
  groups.map((group) => {
    const count = group.memberIds.length;
    const members =
      count === 0
        ? "aucun membre (à compléter avant de lancer)"
        : `${count} ${count > 1 ? "membres" : "membre"}`;
    const office = offices.find((candidate) => candidate.id === group.officeId)?.name;
    return {
      value: `${GROUP_PREFIX}${group.id}`,
      label: [`Groupe ${group.name}`, members, ...(office ? [office] : [])].join(" · "),
      disabled: false,
    };
  });

/** Règle du moteur (#73) rappelée dans l'éditeur : seul un agent installé dans un bureau peut travailler. */
export const AGENT_OFFICE_HINT =
  "Seuls les agents installés dans un bureau peuvent tenir une étape : le lancement refuse les autres.";

export interface AgentOption {
  readonly value: string;
  readonly label: string;
  readonly disabled: boolean;
}

/** Les agents proposés (nom, métier, bureau), hors CEO ; sans bureau : signalé et non choisissable. */
export function agentOptions(agents: readonly AgentChoice[]): AgentOption[] {
  return agents
    .filter((agent) => agent.kind !== "ceo")
    .map((agent) =>
      agent.officeName === null
        ? {
            value: agent.id,
            label: `${agent.name} · ${agent.jobTitle} · sans bureau (placez-la dans un bureau pour la choisir)`,
            disabled: true,
          }
        : {
            value: agent.id,
            label: `${agent.name} · ${agent.jobTitle} · ${agent.officeName}`,
            disabled: false,
          },
    );
}

/** Ce qui cloche pour l'agent ou le groupe d'une étape (à réparer), ou `null` : propre à chaque étape, sans règle cachée. */
export function agentProblem(
  step: WorkflowStep,
  isAgent: AgentCheck,
  isGroup: GroupCheck = () => false,
): string | null {
  const groupId = groupOfStep(step);
  if (groupId !== null) return isGroup(groupId) ? null : "Groupe supprimé : choisissez-en un autre";
  if (step.agentId === null) return "Choisissez un destinataire pour cette étape";
  return isAgent(step.agentId) ? null : "Agent renvoyé : choisissez-en un autre";
}

// --- Validation en direct -----------------------------------------------------------------------

/** Où afficher une erreur : le workflow (champ), ou une étape (numéro, identifiant, champ). */
export type EditorError =
  | {
      readonly scope: "workflow";
      readonly field: string | null;
      readonly message: string;
      readonly summary: string;
    }
  | {
      readonly scope: "step";
      readonly index: number;
      readonly stepId: string;
      readonly field: string | null;
      readonly message: string;
      readonly summary: string;
    };

/** Champs d'étape que l'éditeur affiche : les autres (identifiant, type) retombent sur l'étape. */
const SHOWN_STEP_FIELDS = new Set(["title", "instructions", "agentId", "next", "onOk", "onKo"]);
const STEP_FIELD = /^steps\.(\d+)(?:\.(\w+))?$/;

/** Place une erreur (`field` du domaine ou de l'API : `steps.2.title`, `name`…) sur l'étape ou le champ. */
export function locateError(
  form: EditorForm,
  failure: { field?: string | undefined; message: string },
): EditorError {
  const { field, message } = failure;
  const match = field === undefined ? null : STEP_FIELD.exec(field);
  const index = match ? Number(match[1]) : -1;
  const step = form.steps[index];
  if (match && step) {
    return {
      scope: "step",
      index,
      stepId: step.id,
      field: match[2] !== undefined && SHOWN_STEP_FIELDS.has(match[2]) ? match[2] : null,
      message,
      summary: `Étape ${index + 1} : ${message}`,
    };
  }
  return { scope: "workflow", field: field ?? null, message, summary: message };
}

export type EditorValidation =
  | { readonly draft: WorkflowDraft; readonly error: null }
  | { readonly draft: null; readonly error: EditorError };

/** Les règles du domaine, sur le brouillon de l'éditeur ; la première erreur est placée sur son étape. */
export function validateEditor(
  form: EditorForm,
  isAgent: AgentCheck,
  isGroup?: GroupCheck,
): EditorValidation {
  const checked = checkWorkflowDraft(toDraft(form), isAgent, isGroup);
  if (checked.ok) return { draft: checked.value, error: null };
  const { message } = checked.error;
  const field = "field" in checked.error ? checked.error.field : undefined;
  return { draft: null, error: locateError(form, { field, message }) };
}

/**
 * Ce que le schéma en direct dessine (#322) : le brouillon en cours, dans l'ordre de la liste (la première
 * étape est le départ). Le nom a un repli tant qu'il n'est pas saisi, pour que la phrase lue par les
 * lecteurs d'écran reste complète.
 */
export const liveSchemaSource = (
  form: EditorForm,
): Pick<Workflow, "name" | "steps" | "startStepId"> => ({
  name: form.name.trim() || "nouveau workflow",
  steps: form.steps,
  startStepId: form.steps[0]?.id ?? "",
});
