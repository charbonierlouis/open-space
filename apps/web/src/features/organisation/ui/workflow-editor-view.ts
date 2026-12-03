import {
  DEFAULT_MAX_LOOPS,
  END,
  MAX_WORKFLOW_STEPS,
  checkWorkflowDraft,
  thenStep,
  type Continuation,
  type RoleCheck,
  type Workflow,
  type WorkflowDraft,
  type WorkflowStep,
} from "../domain/workflow";
import { GENERIC_WORKFLOW_ROLES } from "../domain/workflow-role";
import { RECRUITMENT_CATALOGUE } from "../domain/recruitment-catalogue";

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

export const emptyStep = (id: string, type: StepType): WorkflowStep =>
  type === "work"
    ? { id, type, title: "", instructions: "", role: "developer", next: END }
    : { id, type, title: "", instructions: "", role: "reviewer", onOk: END, onKo: END };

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
  patch: Partial<Pick<WorkflowStep, "title" | "instructions" | "role">>,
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

// --- Modèles de consignes -----------------------------------------------------------------------

export interface StepTemplate {
  readonly id: string;
  readonly label: string;
  readonly type: StepType;
  readonly title: string;
  readonly role: string;
  readonly instructions: string;
}

const VERDICT = "Dis si c'est bon ou non, et pourquoi.";

const TEMPLATES: readonly StepTemplate[] = [
  {
    id: "develop",
    label: "Développer",
    type: "work",
    title: "Développer",
    role: "developer",
    instructions: "Écris le code demandé par la tâche, simplement et proprement.",
  },
  {
    id: "write",
    label: "Rédiger",
    type: "work",
    title: "Rédiger",
    role: "writer",
    instructions: "Rédige le texte demandé par la tâche, clair et adapté à son public.",
  },
  {
    id: "fix",
    label: "Corriger",
    type: "work",
    title: "Corriger",
    role: "developer",
    instructions:
      "Corrige le travail en tenant compte des remarques de l'étape précédente, sans rien ajouter d'autre.",
  },
  {
    id: "review-code",
    label: "Relire le code",
    type: "check",
    title: "Relire le code",
    role: "reviewer",
    instructions: `Relis le code produit : lisibilité, simplicité, erreurs. ${VERDICT}`,
  },
  {
    id: "test",
    label: "Tester",
    type: "check",
    title: "Tester",
    role: "qa-tester",
    instructions: `Teste le résultat comme le ferait un utilisateur et vérifie qu'il répond à la tâche. ${VERDICT}`,
  },
  {
    id: "review-text",
    label: "Relire le texte",
    type: "check",
    title: "Relire le texte",
    role: "reviewer",
    instructions: `Relis le texte : clarté, ton, fautes. ${VERDICT}`,
  },
  {
    id: "security",
    label: "Vérifier la sécurité",
    type: "check",
    title: "Vérifier la sécurité",
    role: "security-reviewer",
    instructions: `Cherche les failles de sécurité du code produit. ${VERDICT}`,
  },
];

export const templatesFor = (type: StepType): readonly StepTemplate[] =>
  TEMPLATES.filter((template) => template.type === type);

/** Insère un modèle : titre (s'il est vide), rôle, et consignes (à la suite de celles déjà écrites). */
export function applyTemplate(form: EditorForm, index: number, templateId: string): EditorForm {
  const step = form.steps[index];
  const template = TEMPLATES.find((candidate) => candidate.id === templateId);
  if (!step || !template || template.type !== step.type) return form;
  const existing = step.instructions.trim();
  return updateStep(form, index, {
    title: step.title.trim() === "" ? template.title : step.title,
    role: template.role,
    instructions:
      existing === "" ? template.instructions : `${step.instructions}\n\n${template.instructions}`,
  });
}

// --- Rôles --------------------------------------------------------------------------------------

export interface RoleGroup {
  readonly label: string;
  readonly options: readonly { value: string; label: string }[];
}

export function roleOptions(custom: readonly { id: string; label: string }[]): RoleGroup[] {
  const groups: RoleGroup[] = [
    {
      label: "Rôles courants",
      options: GENERIC_WORKFLOW_ROLES.map((role) => ({ value: role.id, label: role.label })),
    },
    {
      label: "Métiers de la boutique",
      options: RECRUITMENT_CATALOGUE.map((profile) => ({
        value: profile.id,
        label: profile.jobTitle,
      })),
    },
    { label: "Mes agents", options: custom.map((p) => ({ value: p.id, label: p.label })) },
  ];
  return groups.filter((group) => group.options.length > 0);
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
const SHOWN_STEP_FIELDS = new Set(["title", "instructions", "role", "next", "onOk", "onKo"]);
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
export function validateEditor(form: EditorForm, isRole: RoleCheck): EditorValidation {
  const checked = checkWorkflowDraft(toDraft(form), isRole);
  if (checked.ok) return { draft: checked.value, error: null };
  const { message } = checked.error;
  const field = "field" in checked.error ? checked.error.field : undefined;
  return { draft: null, error: locateError(form, { field, message }) };
}
