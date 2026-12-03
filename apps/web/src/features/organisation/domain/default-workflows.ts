import { DEFAULT_MAX_LOOPS, END, thenStep, type Workflow, type WorkflowStep } from "./workflow";

// Workflows par défaut (#71) : catalogue intégré au code, non modifiable (`origin: "builtin"`,
// dates à 0), duplicable en workflow personnel. Les rôles sont des rôles génériques ou des profils
// de la boutique (`recruitment-catalogue.ts`). Identifiants stables : ne jamais les renommer.

const work = (
  id: string,
  title: string,
  role: string,
  instructions: string,
  next: string,
): WorkflowStep => ({ id, type: "work", title, role, instructions, next: thenStep(next) });

const check = (
  id: string,
  title: string,
  role: string,
  instructions: string,
  onOk: string | null,
  onKo: string,
): WorkflowStep => ({
  id,
  type: "check",
  title,
  role,
  instructions,
  onOk: onOk === null ? END : thenStep(onOk),
  onKo: thenStep(onKo),
});

const builtin = (
  id: string,
  name: string,
  description: string,
  startStepId: string,
  steps: WorkflowStep[],
): Workflow => ({
  id,
  origin: "builtin",
  name,
  description,
  startStepId,
  steps,
  maxLoops: DEFAULT_MAX_LOOPS,
  createdAt: 0,
  updatedAt: 0,
});

const FIX_AFTER_REVIEW =
  "Corrige le code en tenant compte des remarques de la relecture, sans rien ajouter d'autre.";

export const DEFAULT_WORKFLOWS: readonly Workflow[] = [
  builtin(
    "dev-reviewed-tested",
    "Développement relu et testé",
    "Un développeur écrit la fonctionnalité, puis elle est relue, vérifiée côté sécurité et testée. Chaque étape qui n'est pas bonne renvoie au développeur, puis à la relecture.",
    "develop",
    [
      work(
        "develop",
        "Écrire le code de la fonctionnalité",
        "developer",
        "Écris le code de la fonctionnalité demandée par la tâche, simplement et proprement.",
        "review",
      ),
      check(
        "review",
        "Relecture du code",
        "reviewer",
        "Relis le code produit : lisibilité, simplicité, erreurs. Dis si c'est bon ou non, et pourquoi.",
        "security",
        "fix-review",
      ),
      work("fix-review", "Corriger le code", "developer", FIX_AFTER_REVIEW, "review"),
      check(
        "security",
        "Relecture de sécurité",
        "security-reviewer",
        "Cherche les failles de sécurité du code produit. Dis si c'est bon ou non, et pourquoi.",
        "qa",
        "fix-security",
      ),
      work(
        "fix-security",
        "Corriger les failles",
        "developer",
        "Corrige les failles de sécurité signalées, sans rien ajouter d'autre.",
        "review",
      ),
      check(
        "qa",
        "Tests QA",
        "qa-tester",
        "Teste la fonctionnalité comme le ferait un utilisateur et vérifie qu'elle répond à la tâche. Dis si c'est bon ou non, et pourquoi.",
        null,
        "fix-qa",
      ),
      work(
        "fix-qa",
        "Corriger les défauts",
        "developer",
        "Corrige les défauts trouvés par les tests, sans rien ajouter d'autre.",
        "review",
      ),
    ],
  ),
  builtin(
    "dev-reviewed",
    "Développement relu",
    "Un développeur écrit le code, puis il est relu. Si la relecture n'est pas bonne, le développeur corrige et le code est relu à nouveau.",
    "develop",
    [
      work(
        "develop",
        "Écrire le code",
        "developer",
        "Écris le code demandé par la tâche, simplement et proprement.",
        "review",
      ),
      check(
        "review",
        "Relecture du code",
        "reviewer",
        "Relis le code produit : lisibilité, simplicité, erreurs. Dis si c'est bon ou non, et pourquoi.",
        null,
        "fix",
      ),
      work("fix", "Corriger le code", "developer", FIX_AFTER_REVIEW, "review"),
    ],
  ),
  builtin(
    "writing-reviewed",
    "Rédaction relue",
    "Un rédacteur écrit le texte, puis il est relu. Si la relecture n'est pas bonne, le rédacteur le reprend et il est relu à nouveau.",
    "write",
    [
      work(
        "write",
        "Rédiger le texte",
        "writer",
        "Rédige le texte demandé par la tâche, clair et adapté à son public.",
        "review",
      ),
      check(
        "review",
        "Relecture du texte",
        "reviewer",
        "Relis le texte : clarté, ton, fautes. Dis si c'est bon ou non, et pourquoi.",
        null,
        "rewrite",
      ),
      work(
        "rewrite",
        "Reprendre le texte",
        "writer",
        "Reprends le texte en tenant compte des remarques de la relecture, sans rien ajouter d'autre.",
        "review",
      ),
    ],
  ),
];

export const findDefaultWorkflow = (id: string): Workflow | undefined =>
  DEFAULT_WORKFLOWS.find((workflow) => workflow.id === id);

export const isDefaultWorkflowId = (id: string): boolean => findDefaultWorkflow(id) !== undefined;
