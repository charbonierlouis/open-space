import type { Id } from "@open-space/shared/domain";
import type { Agent, AgentChanges, AgentDraft } from "../domain/agent";
import type { TaskAssignment } from "../domain/dispatch";
import type { FloorSlot } from "../domain/floor-slot";
import type { Office, OfficeChanges, OfficeDraft } from "../domain/office";
import type { Result } from "../domain/result";
import type { AliveSession } from "../domain/task";
import type { TaskLifecycleEvent } from "../domain/task-lifecycle";

/** Demande de recrutement : la configuration de l'agent et le bureau où il prend place. */
export type HireAgentRequest = AgentDraft & { readonly officeId: Id };

/**
 * Modification d'un agent : sa configuration (champs de la fiche) et, s'il change de bureau, le
 * bureau cible (l'agent prend le premier poste libre). Les deux partent dans **un seul** appel : le
 * serveur les applique ensemble ou pas du tout.
 */
export interface AgentRevisionRequest {
  readonly changes: AgentChanges;
  /** Absent : l'agent ne change pas de bureau. */
  readonly officeId?: Id;
}

/** Pourquoi un appel à l'API de l'Organisation a échoué, vu du navigateur. */
export type OrganisationApiFailure =
  /** Réseau, API désactivée (503), erreur serveur ou réponse illisible : rien d'exploitable. */
  | { readonly kind: "unavailable" }
  /** L'API a refusé la requête (validation, conflit…) avec un message affichable. */
  | {
      readonly kind: "rejected";
      readonly code: string;
      readonly message: string;
      readonly field?: string;
    };

/**
 * Port sortant : l'API locale de l'Organisation (`/api/offices`, `/api/agents`) lue depuis le
 * navigateur. Parle en entités du domaine ; l'adapter traduit le JSON et gère le transport.
 *
 * Contrat de durée : chaque appel (en particulier `hireAgent` et les lectures) doit se terminer en
 * **temps borné**, par un résultat ou par `unavailable` (l'adapter `fetch` pose un
 * `AbortSignal.timeout`). La file de recrutements de la session attend la fin de chaque appel : un
 * appel qui ne se terminerait jamais bloquerait tous les recrutements suivants.
 */
export interface OrganisationApi {
  /** Bureaux, dans l'ordre de création. */
  listOffices(): Promise<Result<readonly Office[], OrganisationApiFailure>>;
  listAgents(): Promise<Result<readonly Agent[], OrganisationApiFailure>>;
  /** Emplacements où ouvrir un bureau (étage compact : distance à l'origine, puis y, puis x), calculés par le serveur. */
  listFreeSlots(): Promise<Result<readonly FloorSlot[], OrganisationApiFailure>>;
  /**
   * Ouvre un bureau. Sans `slot`, le serveur choisit le premier emplacement libre ; un emplacement
   * pris (`slot_taken`) ou non voisin (`slot_not_adjacent`) est refusé avec un message affichable.
   */
  createOffice(draft: OfficeDraft): Promise<Result<Office, OrganisationApiFailure>>;
  /** Modifie un bureau (nom, ambiance…) ; refus `not_found` si le bureau a disparu. */
  updateOffice(
    officeId: Id,
    changes: OfficeChanges,
  ): Promise<Result<Office, OrganisationApiFailure>>;
  /** Ferme un bureau vide ; refus `office_not_empty` (agents ou tâches) ou `not_found`. */
  closeOffice(officeId: Id): Promise<Result<void, OrganisationApiFailure>>;
  /**
   * Recrute un agent ; l'API reste l'autorité (bureau plein : refus `office_full`). Le serveur rend
   * le nom unique dans le bureau : l'agent renvoyé porte le nom final, à afficher tel quel.
   */
  hireAgent(request: HireAgentRequest): Promise<Result<Agent, OrganisationApiFailure>>;
  /**
   * Modifie un agent et, au besoin, le déplace (un seul appel, atomique). Refus : `not_found` (agent
   * renvoyé ailleurs), `unknown_reference` (bureau disparu), `office_full`, `agent_has_open_tasks`
   * (déplacement d'un agent occupé), `invalid` (champ).
   */
  reviseAgent(
    agentId: Id,
    revision: AgentRevisionRequest,
  ): Promise<Result<Agent, OrganisationApiFailure>>;
  /** Renvoie un agent ; refus `agent_has_open_tasks` (tâche à faire ou en cours) ou `not_found`. */
  dismissAgent(agentId: Id): Promise<Result<void, OrganisationApiFailure>>;
  /**
   * Relaie au serveur un `task.*` reçu du bridge (`started`, `completed`, `failed`, `rejected`).
   * L'application est idempotente côté serveur : `ignored` pour un doublon ou une exécution ancienne.
   */
  relayLifecycleEvent(
    event: TaskLifecycleEvent,
  ): Promise<Result<{ readonly outcome: "applied" | "ignored" }, OrganisationApiFailure>>;
  /**
   * Demande au serveur de réserver les tâches à envoyer au bridge (au plus `capacity`, une par
   * agent) et renvoie leurs affectations, prêtes pour `task.assign`. Aucune tâche : liste vide.
   */
  claimTasks(capacity: number): Promise<Result<readonly TaskAssignment[], OrganisationApiFailure>>;
  /**
   * Rapporte les sessions vivantes du bridge ; le serveur déclare perdues les tâches en cours qui
   * n'y figurent plus (délai de grâce compris) et renvoie leurs identifiants.
   */
  reconcile(
    alive: readonly AliveSession[],
  ): Promise<Result<{ readonly lost: readonly Id[] }, OrganisationApiFailure>>;
}
