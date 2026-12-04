import type { CompanyTemplateView } from "../application/company-template-api";

export const TEMPLATE_TEXT = {
  title: "Que voulez-vous faire avec votre équipe ?",
  subtitle: "Choisissez un point de départ : des bureaux et des agents prêts à travailler.",
  groupLabel: "Modèles d'entreprise",
  emptyCompany: "Entreprise vide",
  emptyCompanyHint: "Je construis mes bureaux moi-même.",
  continue: "Voir l'aperçu",
  toolsContinue: "Choisir les outils",
  toolsBack: "Retour à l'aperçu",
  toolsIntro:
    "Les outils sont facultatifs : vous pourrez en ajouter ou en retirer plus tard, dans « Outils de l'entreprise ».",
  change: "Changer de modèle",
  create: "Créer mon entreprise",
  creating: "Création…",
  projectLater: "Plus tard",
  unlinkedProjectHint:
    "Reliez votre ordinateur pour choisir un dossier. En attendant, laissez « Plus tard » : vous choisirez le projet de chaque bureau ensuite.",
  laterHint:
    "Un bureau sans projet accueille ses agents, mais les tâches attendent qu'un projet soit choisi.",
  projectListLoadingHint:
    "Les projets de votre ordinateur se chargent… Laissez « Plus tard » en attendant.",
  projectListFailedHint:
    "La liste des projets n'a pas pu être lue. Laissez « Plus tard » : vous choisirez le projet de chaque bureau ensuite.",
  projectLabel: "Projet",
  failure: "L'entreprise n'a pas pu être créée pour le moment. Réessayez.",
  loadFailure: "Les modèles ne sont pas disponibles pour le moment.",
} as const;

export type TemplateStep = "pick" | "preview" | "tools";

export interface TemplateStepView {
  readonly number: number;
  readonly label: string;
  readonly state: "done" | "current" | "todo";
}

const STEP_ORDER: readonly { id: TemplateStep; label: string }[] = [
  { id: "pick", label: "Modèle" },
  { id: "preview", label: "Aperçu" },
  { id: "tools", label: "Outils" },
];

/** Fil d'étapes « 1 · Modèle », « 2 · Aperçu », « 3 · Outils » : les passées sont faites, la courante marquée. */
export function templateSteps(current: TemplateStep): TemplateStepView[] {
  const at = STEP_ORDER.findIndex((step) => step.id === current);
  return STEP_ORDER.map((step, index) => ({
    number: index + 1,
    label: step.label,
    state: index < at ? "done" : index === at ? "current" : "todo",
  }));
}

const count = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** « 2 bureaux · 4 agents » (singulier jusqu'à 1). */
export const countSummary = (offices: number, agents: number): string =>
  `${count(offices, "bureau", "bureaux")} · ${count(agents, "agent", "agents")}`;

export function templateSummary(template: CompanyTemplateView): string {
  const agents = template.offices.reduce((sum, office) => sum + office.agents.length, 0);
  return countSummary(template.offices.length, agents);
}

export interface PreviewView {
  /** Clés des bureaux « Plus tard » (sans projet pour l'instant). */
  readonly missing: readonly string[];
  /** Projets nettoyés, un par bureau renseigné (les autres sont absents). */
  readonly projects: Readonly<Record<string, string>>;
  readonly canCreate: boolean;
}

/** Le projet de chaque bureau est facultatif (#138) : « Plus tard » se choisit après la création. */
export function previewView(
  template: CompanyTemplateView,
  chosen: Readonly<Record<string, string>>,
  submitting = false,
): PreviewView {
  const projects: Record<string, string> = {};
  const missing: string[] = [];
  for (const office of template.offices) {
    const project = (chosen[office.key] ?? "").trim();
    if (project) projects[office.key] = project;
    else missing.push(office.key);
  }
  return { missing, projects, canCreate: !submitting };
}

export interface ProjectSelectView {
  readonly options: readonly { readonly value: string; readonly label: string }[];
  /** Rien d'autre que « Plus tard » à choisir. */
  readonly disabled: boolean;
  readonly hint: string | null;
}

/**
 * Options du sélecteur « Projet » d'un bureau du modèle : « Plus tard » d'abord (valeur vide), puis
 * les projets de l'ordinateur relié. Sans bridge, aucune liste : « Plus tard » seul, avec une explication.
 */
export function projectChoiceFor({
  linked,
  names,
  listStatus = "listed",
}: {
  linked: boolean;
  names: readonly string[];
  /** État de la liste des projets de l'ordinateur relié (« listed » par défaut). */
  listStatus?: "loading" | "listed" | "unavailable";
}): ProjectSelectView {
  const later = { value: "", label: TEMPLATE_TEXT.projectLater };
  const listed = linked ? names : [];
  return {
    options: [later, ...listed.map((name) => ({ value: name, label: name }))],
    disabled: listed.length === 0,
    hint: !linked
      ? TEMPLATE_TEXT.unlinkedProjectHint
      : listStatus === "unavailable"
        ? TEMPLATE_TEXT.projectListFailedHint
        : listStatus === "loading"
          ? TEMPLATE_TEXT.projectListLoadingHint
          : null,
  };
}

/** L'écran suit « Votre entreprise est prête », et seulement tant que l'entreprise n'a aucun bureau standard. */
export function shouldOfferTemplate(state: {
  companyReady: boolean;
  welcomePending: boolean;
  officesLoaded: boolean;
  hasStandardOffice: boolean;
  dismissed: boolean;
}): boolean {
  return (
    state.companyReady &&
    !state.welcomePending &&
    state.officesLoaded &&
    !state.hasStandardOffice &&
    !state.dismissed
  );
}
