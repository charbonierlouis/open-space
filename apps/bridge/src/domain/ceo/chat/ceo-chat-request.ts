import type { CeoChatAuthor, CeoProposalOutcome, Id, TaskStatus } from "@open-space/shared/domain";
import type { CeoTeamMember } from "../ceo-request";

/** Rappel d'une proposition passée dans l'historique (histoire, jamais une demande). */
export interface CeoChatProposalTrace {
  title: string;
  agentId: Id;
  outcome: CeoProposalOutcome;
}

/** Message de l'historique de la discussion (du plus ancien au plus récent). */
export interface CeoChatTurn {
  author: CeoChatAuthor;
  text: string;
  proposal?: CeoChatProposalTrace;
}

export interface CeoChatOffice {
  officeId: Id;
  name: string;
  /** Projet du bureau ; vide = aucun projet. */
  project: string;
  /** Places et agents présents ; absents (site avant v31) : aucun recrutement possible. */
  seats?: number;
  headcount?: number;
}

/** Profil du catalogue pas encore embauché, que le CEO peut proposer. */
export interface CeoRecruitableProfile {
  profileId: string;
  role: string;
}

/** Tâche de l'entreprise, réduite à ses métadonnées (ni description ni résultat). */
export interface CeoChatTask {
  taskId: Id;
  title: string;
  status: TaskStatus;
  officeId: Id;
  agentId: Id | null;
  failed: boolean;
}

/** Routine de l'entreprise, réduite à ses métadonnées (jamais la consigne). */
export interface CeoChatRoutine {
  routineId: Id;
  title: string;
  active: boolean;
  officeId: Id;
  assigneeName: string;
  scheduleLabel: string;
  nextRunAt: number | null;
}

/** Données de l'entreprise que le CEO peut lire (le bridge est sans état). */
export interface CeoChatContext {
  now: number;
  timeZone: string;
  offices: CeoChatOffice[];
  team: CeoTeamMember[];
  tasks: CeoChatTask[];
  tasksTruncated: boolean;
  routines: CeoChatRoutine[];
  routinesTruncated: boolean;
  recruitableProfiles?: CeoRecruitableProfile[];
}

/** Demande de discussion validée : un message de l'utilisateur et tout ce qu'il faut pour y répondre. */
export interface CeoChatRequest {
  requestId: Id;
  message: string;
  history: CeoChatTurn[];
  /** Résumé des messages plus anciens ; vide = aucun. */
  summary: string;
  context: CeoChatContext;
  /** Identifiant de modèle ; vide = modèle par défaut du compte. */
  model: string;
  /**
   * Version du protocole négociée avec le site (posée par l'interface, jamais lue du fil) ; absente =
   * ancienne : ni `propose_routine` ni `propose_recruitment` ne sont alors proposés au modèle.
   */
  protocolVersion?: number;
}

/** Statuts de tâche connus (exhaustif, vérifié à la compilation). */
const TASK_STATUS_RECORD: Record<TaskStatus, true> = {
  backlog: true,
  todo: true,
  in_progress: true,
  review: true,
  done: true,
};
export const CEO_CHAT_TASK_STATUSES = Object.keys(TASK_STATUS_RECORD) as readonly TaskStatus[];
