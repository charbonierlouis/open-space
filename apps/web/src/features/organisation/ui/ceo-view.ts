import type { Id } from "@open-space/shared/domain";
import type { CeoFailureKind, CeoRequestEntry } from "../application/ceo-delegation";
import type { Agent } from "../domain/agent";
import type { CeoTeamMember } from "../domain/ceo-team";
import type { Office } from "../domain/office";
import type { TaskCeoDecision } from "../domain/task";
import type { LineView } from "./task-board-view";

/**
 * Modèle de vue de la décision du CEO (#88) : libellés, messages et contenu de la fenêtre « Le CEO
 * propose ». Fonctions pures, sans React ; les textes du modèle sont affichés tels quels, en texte
 * brut (jamais interprétés).
 */

/** L'option placée en premier dans « Assigner à » (maquette « Confier au CEO »). */
export const CEO_OPTION = {
  label: "Laisser le CEO décider",
  detail: "Il choisit la bonne personne et vous dit pourquoi",
} as const;

/** Libellé du bouton qui confie une tâche au CEO. */
export const ASK_CEO_LABEL = "Confier au CEO";

/** Le bureau et l'agent du CEO, ou `null` si l'entreprise n'a pas (encore) son CEO. */
export function findCeo(
  agents: readonly Pick<Agent, "id" | "kind">[],
  offices: readonly Pick<Office, "id" | "kind">[],
): { officeId: Id; agentId: Id } | null {
  const agent = agents.find((candidate) => candidate.kind === "ceo");
  const office = offices.find((candidate) => candidate.kind === "ceo");
  return agent && office ? { officeId: office.id, agentId: agent.id } : null;
}

const FAILURE_MESSAGES: Record<CeoFailureKind, string> = {
  not_linked:
    "Votre ordinateur n'est pas relié : le CEO ne peut pas réfléchir. Reliez-le, ou choisissez un agent vous-même.",
  team_unavailable: "Impossible de lire l'équipe pour le moment. Réessayez dans un instant.",
  ceo_busy: "Le CEO est déjà occupé avec une autre demande. Réessayez dans un instant.",
  invalid_decision:
    "La réponse du CEO n'était pas exploitable. Redemandez-lui, ou choisissez un agent.",
  timeout: "Le CEO a mis trop de temps à répondre. Redemandez-lui, ou choisissez un agent.",
  execution_error:
    "Le CEO n'a pas pu répondre (problème avec Claude sur votre ordinateur). Redemandez-lui, ou choisissez un agent.",
  invalid_request: "Votre ordinateur a refusé la demande au CEO. Choisissez un agent vous-même.",
  not_signed_in:
    "Claude n'est pas connecté sur cet ordinateur : le CEO ne peut pas réfléchir. Connectez Claude, puis redemandez-lui, ou choisissez un agent.",
};

export const ceoFailureMessage = (kind: CeoFailureKind): string => FAILURE_MESSAGES[kind];

/** Ligne d'état de la carte d'une tâche du CEO, selon l'avancement de sa décision. */
export function ceoEntryLine(entry: CeoRequestEntry | undefined): LineView {
  switch (entry?.phase) {
    case "queued":
      return entry.paused
        ? { tone: "waiting", text: "En pause : limite d'utilisation" }
        : { tone: "live", text: "Le CEO termine une autre décision d'abord…" };
    case "thinking":
      return { tone: "live", text: "Le CEO réfléchit…" };
    case "proposal":
    case "assigning":
      return { tone: "waiting", text: "Le CEO a une proposition à valider" };
    case "hire":
      return { tone: "warning", text: `Le CEO suggère d'embaucher un(e) ${entry.suggestedRole}` };
    case "failed":
      return { tone: "alert", text: ceoFailureMessage(entry.failure) };
    default:
      return { tone: "info", text: "En attente de la décision du CEO" };
  }
}

const availability = (member: Pick<CeoTeamMember, "busy">): string =>
  member.busy ? "occupé(e)" : "libre";

/** « Studio Web · site · libre » : bureau, projet (s'il y en a un), disponibilité. */
function where(member: CeoTeamMember): string {
  return [member.officeName, member.project, availability(member)]
    .filter((part) => part !== "")
    .join(" · ");
}

export interface ProposedAgent {
  readonly name: string;
  readonly role: string;
  /** « Studio Web · site · libre ». */
  readonly where: string;
}

/** Contenu de la fenêtre du CEO, selon l'avancement de sa décision. */
export type CeoDialogView =
  | { readonly kind: "idle"; readonly heading: string; readonly body: string }
  | {
      readonly kind: "thinking";
      readonly heading: string;
      readonly body: string;
      /** Attend son tour : le CEO décide d'abord une autre tâche. */
      readonly queued: boolean;
    }
  | {
      readonly kind: "proposal";
      readonly heading: string;
      readonly taskTitle: string;
      readonly agent: ProposedAgent | null;
      /** « Pourquoi : … ». */
      readonly reason: string;
      readonly reformulatedPrompt: string | null;
      /** « Confier à Camille ». */
      readonly confirmLabel: string;
      /** Refus du serveur à la dernière tentative. */
      readonly error: string | null;
      readonly assigning: boolean;
    }
  | {
      readonly kind: "hire";
      readonly heading: string;
      /** « Personne n'a ce profil : embaucher un(e) Designer UI ? » */
      readonly message: string;
      readonly reason: string;
      readonly role: string;
    }
  | {
      readonly kind: "failed";
      readonly heading: string;
      readonly message: string;
      /** Claude n'est pas connecté (#216) : la fenêtre propose « Se connecter à Claude ». */
      readonly needsClaudeLogin: boolean;
    }
  | { readonly kind: "assigned"; readonly heading: string; readonly message: string };

export function ceoDialogView(
  entry: CeoRequestEntry | undefined,
  taskTitle: string,
): CeoDialogView {
  switch (entry?.phase) {
    case undefined:
      return {
        kind: "idle",
        heading: "Confier au CEO",
        body: `Le CEO choisit la bonne personne pour « ${taskTitle} » et vous dit pourquoi.`,
      };
    case "queued":
    case "thinking":
      if (entry.phase === "queued" && entry.paused) {
        return {
          kind: "thinking",
          heading: "En pause : limite d'utilisation",
          body: `Le CEO reprendra seul à la remise à zéro pour « ${taskTitle} ».`,
          queued: true,
        };
      }
      return {
        kind: "thinking",
        heading: "Le CEO réfléchit…",
        body: `Il regarde qui, dans l'équipe, est le mieux placé pour « ${taskTitle} ».`,
        queued: entry.phase === "queued",
      };
    case "proposal":
    case "assigning": {
      const member = entry.team.find((candidate) => candidate.agentId === entry.decision.agentId);
      return {
        kind: "proposal",
        heading: "Le CEO propose",
        taskTitle,
        agent: member ? { name: member.name, role: member.role, where: where(member) } : null,
        reason: `Pourquoi : ${entry.decision.reason}`,
        reformulatedPrompt: entry.decision.reformulatedPrompt ?? null,
        confirmLabel: member ? `Confier à ${member.name}` : "Confier à cet agent",
        error: entry.phase === "proposal" ? entry.error : null,
        assigning: entry.phase === "assigning",
      };
    }
    case "hire":
      return {
        kind: "hire",
        heading: "Le CEO suggère une embauche",
        message: `Personne n'a ce profil : embaucher un(e) ${entry.suggestedRole} ?`,
        reason: `Pourquoi : ${entry.reason}`,
        role: entry.suggestedRole,
      };
    case "failed":
      return {
        kind: "failed",
        heading: "Le CEO n'a pas pu décider",
        message: ceoFailureMessage(entry.failure),
        needsClaudeLogin: entry.failure === "not_signed_in",
      };
    case "assigned":
      return {
        kind: "assigned",
        heading: "Tâche confiée",
        message: `« ${taskTitle} » est confiée.`,
      };
  }
}

export interface TeamChoice {
  readonly agentId: Id;
  readonly name: string;
  readonly initial: string;
  readonly busy: boolean;
  /** « Développeuse front · Studio Web · site · libre ». */
  readonly detail: string;
}

/** Les agents proposés pour un choix manuel (repli, ou « Choisir quelqu'un d'autre »). */
export function teamChoices(team: readonly CeoTeamMember[]): TeamChoice[] {
  return team.map((member) => ({
    agentId: member.agentId,
    name: member.name,
    initial: member.name.trim().charAt(0).toLocaleUpperCase("fr") || "?",
    busy: member.busy,
    detail: [member.role, where(member)].filter((part) => part !== "").join(" · "),
  }));
}

/**
 * Consigne à envoyer après « Modifier » : le texte saisi, ou `""` (aucune reformulation, la
 * description d'origine reste utilisée) s'il est vide ou, sans reformulation du CEO, identique à la
 * description.
 */
export function editedPrompt(
  original: { reformulated: string | null; description: string },
  text: string,
): string {
  const typed = text.trim();
  if (typed === "") return "";
  if (original.reformulated === null && typed === original.description.trim()) return "";
  return typed;
}

export interface DecisionTrace {
  /** « Confiée par le CEO à Camille ». */
  readonly headline: string;
  /** « Pourquoi : … » ; `null` quand c'est l'utilisateur qui a choisi. */
  readonly reason: string | null;
  /** Consigne reformulée par le CEO, si elle existe. */
  readonly prompt: string | null;
}

/** La décision, telle que le détail de la tâche la garde (texte brut). */
export function decisionTrace(decision: TaskCeoDecision, agentName: string | null): DecisionTrace {
  const who = agentName ?? "l'agent";
  // La consigne reformulée pilote l'agent : elle est toujours montrée, quelle que soit la source.
  if (decision.source === "user") {
    return {
      headline: `Confiée par vous à ${who}`,
      reason: null,
      prompt: decision.reformulatedPrompt,
    };
  }
  return {
    headline: `Confiée par le CEO à ${who}`,
    reason: `Pourquoi : ${decision.reason}`,
    prompt: decision.reformulatedPrompt,
  };
}

/**
 * Ce qu'on annonce (région vocale du tableau) quand le CEO répond alors que sa fenêtre est fermée :
 * la proposition, la suggestion d'embauche ou l'échec. Le reste ne s'annonce pas.
 */
export function ceoAnnouncement(entry: CeoRequestEntry): string | null {
  const title = `« ${entry.brief.title} »`;
  switch (entry.phase) {
    case "proposal":
      return `Le CEO a une proposition pour ${title}.`;
    case "hire":
      return `Le CEO suggère d'embaucher un(e) ${entry.suggestedRole} pour ${title}.`;
    case "failed":
      return `Le CEO n'a pas pu décider : ${ceoFailureMessage(entry.failure)}`;
    default:
      return null;
  }
}
