import type { Id, ToolApprovalPolicy } from "@open-space/shared/domain";
import type { AgentRevisionRequest } from "../application/organisation-api";
import type { AgentChangeFailure } from "../application/revise-agent-from-browser";
import {
  agentChangesFrom,
  isUnrestrictedAgent,
  type Agent,
  type AgentChangeErrors,
  type AgentChanges,
} from "../domain/agent";
import { AGENT_COLORS } from "../domain/agent-palette";
import { ensureOfficeAcceptsHires, isCeoAgent } from "../domain/ceo";
import type { Office } from "../domain/office";
import type { Roster } from "../domain/roster";
import { ensureSeatAvailable } from "../domain/staffing";
import { NOT_READY_MESSAGE } from "./office-errors-view";
import { seatsLabel } from "./office-cards-view";

/** Saisie de la fiche d'un agent (les valeurs que les champs affichent). */
export interface AgentForm {
  readonly name: string;
  readonly role: string;
  readonly color: string;
  /** Bureau choisi ; celui de l'agent tant qu'il ne bouge pas. */
  readonly officeId: Id | null;
  readonly toolApproval: ToolApprovalPolicy;
  /** Personnalité et consignes. */
  readonly systemPrompt: string;
}

export function formFromAgent(agent: Agent): AgentForm {
  return {
    name: agent.name,
    role: agent.role,
    color: agent.appearance.color,
    officeId: agent.officeId,
    toolApproval: agent.toolApproval,
    systemPrompt: agent.systemPrompt,
  };
}

/** Ce que « Enregistrer » enverrait : les champs modifiés, le bureau s'il change, et leur nombre. */
export interface PendingChanges extends Partial<Pick<AgentRevisionRequest, "officeId">> {
  readonly changes: AgentChanges;
  readonly count: number;
}

/**
 * Compare la saisie à l'agent (la normalisation est celle du domaine : `agentChangesFrom`) et ajoute le
 * bureau s'il change.
 */
export function pendingChanges(agent: Agent, form: AgentForm): PendingChanges {
  const changes = agentChangesFrom(agent, {
    name: form.name,
    role: form.role,
    color: form.color,
    // Un agent restreint ne change pas de politique (API : 422), même si la saisie en garde une.
    toolApproval: canChooseApproval(agent) ? form.toolApproval : agent.toolApproval,
    systemPrompt: form.systemPrompt,
  });
  const moving = form.officeId !== null && form.officeId !== agent.officeId;
  return {
    changes,
    ...(moving ? { officeId: form.officeId } : {}),
    count: Object.keys(changes).length + (moving ? 1 : 0),
  };
}

/**
 * « Façon de travailler » : seulement pour un agent non restreint (#187). Pour un agent restreint, la
 * politique découle de ses capacités (section « Ce que X peut faire »), l'API refuse de la changer.
 */
export const canChooseApproval = (agent: Pick<Agent, "kind" | "requestableTools">): boolean =>
  isUnrestrictedAgent(agent);

/**
 * Le même agent a été relu (modification depuis un autre onglet, ou enregistrement) : les champs que
 * l'utilisateur n'a pas touchés (égaux à `base`, la saisie de départ) prennent la nouvelle valeur de
 * l'agent, les champs touchés gardent la saisie.
 */
export function rebaseForm(base: AgentForm, form: AgentForm, agent: Agent): AgentForm {
  const fresh = formFromAgent(agent);
  const pick = <K extends keyof AgentForm>(field: K): AgentForm[K] =>
    form[field] === base[field] ? fresh[field] : form[field];
  return {
    name: pick("name"),
    role: pick("role"),
    color: pick("color"),
    officeId: pick("officeId"),
    // Agent restreint entre-temps : le choix a disparu de la fiche, il ne reste rien à enregistrer.
    toolApproval: canChooseApproval(agent) ? pick("toolApproval") : fresh.toolApproval,
    systemPrompt: pick("systemPrompt"),
  };
}

/** « Enregistrer », puis « Enregistrer · 2 modifications ». */
export function saveLabel(count: number): string {
  if (count === 0) return "Enregistrer";
  return `Enregistrer · ${count} modification${count > 1 ? "s" : ""}`;
}

/** Façons de travailler (la politique d'approbation), en mots simples. */
export const APPROVAL_CHOICES: readonly {
  value: ToolApprovalPolicy;
  label: string;
  hint: string;
}[] = [
  {
    value: "ask_always",
    label: "Me demander avant chaque action",
    hint: "Même une simple lecture attend votre accord.",
  },
  {
    value: "auto_read_only",
    label: "Lire librement, demander pour le reste",
    hint: "Lire votre projet se fait sans demander ; modifier un fichier ou lancer une commande attend votre accord.",
  },
];

/** Noms lisibles des couleurs de la palette (libellé de présentation : le domaine ne porte que le `#rrggbb`). */
export const COLOR_NAMES: Readonly<Record<string, string>> = {
  "#3b82f6": "Bleu",
  "#8b5cf6": "Violet",
  "#f59e0b": "Ambre",
  "#ec4899": "Rose",
  "#84cc16": "Citron vert",
  "#e76f51": "Corail",
  "#2a9d8f": "Turquoise",
  "#264653": "Ardoise",
  "#ef4444": "Rouge",
  "#06b6d4": "Cyan",
  "#6366f1": "Indigo",
  "#78716c": "Pierre",
  "#0f172a": "Nuit",
  "#1d4ed8": "Outremer",
  "#7c3aed": "Améthyste",
  "#dc2626": "Rubis",
  "#ea580c": "Brique",
  "#0e7490": "Pétrole",
  "#059669": "Émeraude",
  "#be185d": "Framboise",
  "#db2777": "Fuchsia",
  "#e11d48": "Cerise",
  "#ca8a04": "Moutarde",
  "#9333ea": "Pourpre",
  "#14b8a6": "Lagon",
  "#111827": "Encre",
  "#facc15": "Soleil",
  "#0ea5e9": "Ciel",
  "#64748b": "Ardoise claire",
  "#16a34a": "Vert",
};

export interface ColorChoice {
  readonly color: string;
  readonly name: string;
  readonly selected: boolean;
}

/**
 * La palette, avec la couleur choisie cochée. Une couleur hors palette (agent ancien, créé par l'API)
 * est proposée en plus : elle ne se perd pas.
 */
export function colorChoices(
  current: string,
  saved: string = current,
  /** Nom de la couleur `saved` quand elle est hors palette. */
  savedName: string = "Couleur actuelle",
): ColorChoice[] {
  const wanted = current.toLowerCase();
  const choices: ColorChoice[] = AGENT_COLORS.map((color) => ({
    color,
    name: COLOR_NAMES[color] ?? color,
    selected: color === wanted,
  }));
  // La couleur enregistrée hors palette reste proposée même quand on en choisit une autre.
  const extras = [...new Set([saved.toLowerCase(), wanted])].filter(
    (color) => !AGENT_COLORS.includes(color),
  );
  return [
    ...choices,
    ...extras.map((color) => ({ color, name: savedName, selected: color === wanted })),
  ];
}

export interface OfficeChoice {
  readonly id: Id;
  readonly name: string;
  readonly seatsLabel: string;
  readonly current: boolean;
  readonly disabled: boolean;
  readonly note: string | null;
}

/**
 * Le bureau réellement pris en compte : celui choisi s'il existe encore, sinon celui de l'agent (un
 * bureau fermé ailleurs ne doit pas être envoyé). Ce que la liste affiche est toujours ce qui est envoyé.
 */
export function effectiveOfficeId(
  officeId: Id | null,
  agent: Agent,
  offices: readonly Office[],
): Id | null {
  return officeId !== null && offices.some((office) => office.id === officeId)
    ? officeId
    : agent.officeId;
}

/** Valeur de la liste des bureaux : l'identifiant s'il est connu, sinon `""` (choix de remplacement). */
export function officeSelectValue(officeId: Id | null, offices: readonly Office[]): string {
  return officeId !== null && offices.some((office) => office.id === officeId) ? officeId : "";
}

/** La fiche d'un agent embauché se modifie et se renvoie ; celle du CEO (agent système) est en lecture seule. */
export const isSheetEditable = (agent: Pick<Agent, "kind">): boolean => !isCeoAgent(agent);

/**
 * Bureaux où déplacer l'agent (il prend le premier poste libre). Un bureau complet est désactivé,
 * sauf celui où l'agent est déjà (il y a sa place). La règle est celle du domaine (`staffing`).
 */
export function officeChoices(
  offices: readonly Office[],
  agentsByOffice: Roster,
  agent: Agent,
): OfficeChoice[] {
  // Le bureau du CEO n'accueille personne : jamais proposé (sauf si l'agent y est, c'est le CEO).
  const reachable = offices.filter(
    (office) => office.id === agent.officeId || ensureOfficeAcceptsHires(office).ok,
  );
  return reachable.map((office) => {
    const headcount = agentsByOffice[office.id]?.length ?? 0;
    const current = office.id === agent.officeId;
    const full = !ensureSeatAvailable(office, headcount).ok;
    return {
      id: office.id,
      name: office.name,
      seatsLabel: seatsLabel(headcount, office.seats),
      current,
      disabled: full && !current,
      note: full && !current ? "Complet" : null,
    };
  });
}

/**
 * « Dans l'équipe depuis le 25 novembre » : formulation neutre (les agents stockés n'ont pas de pronom).
 * L'année n'est dite que si ce n'est pas l'année en cours. `timeZone` : celui du navigateur par défaut.
 */
export function arrivalLabel(createdAt: number, now: number, timeZone?: string): string {
  const format = new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone,
  });
  const part = (date: number, type: "day" | "month" | "year") =>
    format.formatToParts(date).find((item) => item.type === type)?.value ?? "";
  const day = part(createdAt, "day") === "1" ? "1er" : part(createdAt, "day");
  const sameYear = part(createdAt, "year") === part(now, "year");
  const year = sameYear ? "" : ` ${part(createdAt, "year")}`;
  return `Dans l'équipe depuis le ${day} ${part(createdAt, "month")}${year}`;
}

/** « Voir son poste » : le bureau où poser la caméra, ou pourquoi le bouton est désactivé. */
export function viewPost(
  agent: Agent,
  offices: readonly Office[],
): { officeId: Id | null; explanation: string | null } {
  const office = offices.find((known) => known.id === agent.officeId);
  return office
    ? { officeId: office.id, explanation: null }
    : { officeId: null, explanation: "Cet agent n'a pas de poste dans un bureau." };
}

/** Textes de la confirmation du renvoi : ce qui se passe, sans jargon. */
export function dismissCopy(
  agent: Agent,
  officeName: string | null,
): { title: string; body: string; confirmLabel: string; cancelLabel: string } {
  return {
    title: `Renvoyer ${agent.name} ?`,
    body: `${
      officeName === null ? "Son poste" : `Son poste dans « ${officeName} »`
    } sera libéré. L'historique de son travail reste dans le journal.`,
    confirmLabel: `Oui, renvoyer ${agent.name}`,
    cancelLabel: `Garder ${agent.name}`,
  };
}

/** Message de la liste après un renvoi réussi. */
export function dismissedMessage(name: string, officeName: string | null): string {
  return officeName === null
    ? `${name} a quitté l'équipe.`
    : `${name} a quitté « ${officeName} ». Un poste est libre.`;
}

/** L'agent n'existe plus (renvoyé depuis un autre onglet). */
export function agentGoneMessage(name: string): string {
  return `${name} n'est plus dans l'équipe : renvoyé depuis un autre onglet. La liste est à jour.`;
}

/** Champs que la fiche affiche, dans l'ordre : le focus va au premier en erreur. */
export const AGENT_FIELD_ORDER = ["name", "role", "color", "toolApproval", "systemPrompt"] as const;
export type AgentShownField = (typeof AGENT_FIELD_ORDER)[number];
const isShownField = (field: string): field is AgentShownField =>
  (AGENT_FIELD_ORDER as readonly string[]).includes(field);

export function firstInvalidAgentField(
  fields: Partial<Record<AgentShownField, string>>,
): AgentShownField | null {
  return AGENT_FIELD_ORDER.find((field) => fields[field] !== undefined) ?? null;
}

/** L'échec d'une action sur un agent : erreurs sous leurs champs, et message général (jamais le code). */
export interface AgentFailureView {
  readonly fields: Partial<Record<AgentShownField, string>>;
  readonly message: string | null;
}

/** Le champ de la fiche visé par un refus de l'API (`appearance.color` → `color`), `null` s'il n'est pas affiché. */
function shownFieldOf(field: string | undefined): AgentShownField | null {
  if (field === undefined) return null;
  if (field === "appearance.color") return "color";
  return isShownField(field) ? field : null;
}

function splitErrors(errors: AgentChangeErrors): AgentFailureView {
  const fields: { -readonly [K in AgentShownField]?: string } = {};
  const general: string[] = [];
  for (const [field, message] of Object.entries(errors)) {
    if (isShownField(field)) fields[field] = message;
    else general.push(message);
  }
  return { fields, message: general.length > 0 ? general.join(" ") : null };
}

/**
 * Explique en français un échec d'enregistrement (`save`) ou de renvoi (`dismiss`) : tâche en cours,
 * agent renvoyé ailleurs, bureau plein ou disparu, panne. Un autre refus garde le message de l'API.
 */
export function describeAgentFailure(
  failure: AgentChangeFailure,
  action: "save" | "dismiss",
  name: string,
): AgentFailureView {
  const general = (message: string): AgentFailureView => ({ fields: {}, message });
  switch (failure.kind) {
    case "invalid":
      return splitErrors(failure.errors);
    case "unavailable":
      return general(
        "Le serveur n'a pas répondu : l'action a peut-être été prise en compte (la liste a été relue).",
      );
    case "not_ready":
      return general(NOT_READY_MESSAGE);
    case "rejected": {
      const shown = shownFieldOf(failure.field);
      if (shown !== null) return { fields: { [shown]: failure.message }, message: null };
      switch (failure.code) {
        case "agent_has_open_tasks":
          return general(
            action === "dismiss"
              ? `${name} a encore des tâches à faire ou en cours : terminez-les ou changez leur responsable avant de renvoyer cet agent.`
              : `${name} a encore des tâches à faire ou en cours : un agent occupé ne peut pas changer de bureau. Les autres modifications n'ont pas été enregistrées.`,
          );
        case "not_found":
          return general(agentGoneMessage(name));
        case "office_full":
          return general("Ce bureau n'a plus de poste libre. Choisissez-en un autre.");
        case "unknown_reference":
          return general("Ce bureau n'existe plus. La liste est à jour : choisissez-en un autre.");
        default:
          return general(failure.message);
      }
    }
  }
}

/**
 * L'échec affiché après une modification de la saisie : l'erreur des champs modifiés disparaît, et le
 * message général (bureau plein, tâche en cours…) aussi, devenu périmé. `null` : plus rien à afficher.
 */
export function failureAfterEdit(
  failure: AgentFailureView | null,
  edited: readonly (keyof AgentForm)[],
): AgentFailureView | null {
  if (failure === null) return null;
  const fields: { -readonly [K in AgentShownField]?: string } = {};
  for (const field of AGENT_FIELD_ORDER) {
    const message = failure.fields[field];
    if (message !== undefined && !edited.includes(field)) fields[field] = message;
  }
  return Object.keys(fields).length > 0 ? { fields, message: null } : null;
}

export const UNSAVED_CHANGES_MESSAGE =
  "Modifications non enregistrées : enregistrez ou revenez à la liste.";

/**
 * Échap dans la fiche : avec des modifications non enregistrées, le tiroir reste ouvert (la saisie serait
 * perdue) et on l'annonce ; sinon il se ferme.
 */
export function sheetEscape(changeCount: number): { close: boolean; announce: string | null } {
  return changeCount > 0
    ? { close: false, announce: UNSAVED_CHANGES_MESSAGE }
    : { close: true, announce: null };
}

/**
 * Échap sur la confirmation d'un renvoi : jamais de fermeture du tiroir ; on renonce au renvoi, sauf
 * pendant l'envoi (le renvoi est parti, on ne peut plus y renoncer).
 */
export function dismissEscape(pending: boolean): { preventDefault: true; cancel: boolean } {
  return { preventDefault: true, cancel: !pending };
}
