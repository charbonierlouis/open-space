import type { Id } from "@open-space/shared/domain";
import type { Result } from "../domain/result";

/** L'entreprise telle que le navigateur la connaît (jamais l'identifiant du propriétaire). */
export interface CompanyView {
  readonly id: Id;
  readonly name: string;
  /** Née du rattachement des données d'avant les comptes. */
  readonly claimedLegacy: boolean;
  /** « Laisser le CEO confier directement » (#88) : appliquer la décision du CEO sans confirmation. */
  readonly ceoAutoAssign: boolean;
  /** Nombre maximal d'agents au travail en même temps (#411), de 1 à 10. */
  readonly maxConcurrentAgents: number;
}

/** Ce que la connexion a fait : retrouvé, créé (entreprise vide) ou données d'avant les comptes rattachées. */
export type CompanyOutcome = "existing" | "created" | "claimed_legacy";

export interface CompanyAccess {
  readonly company: CompanyView;
  readonly outcome: CompanyOutcome;
}

export type CompanyApiFailure =
  /** Pas de session (401) : retour à la page de connexion. */
  | { readonly kind: "unauthenticated" }
  /** Réseau, API désactivée, erreur serveur ou réponse illisible. */
  | { readonly kind: "unavailable" }
  /** Refus de l'API avec un message affichable. */
  | {
      readonly kind: "rejected";
      readonly code: string;
      readonly message: string;
      readonly field?: string;
    };

/**
 * Port sortant : `GET` / `PATCH /api/company` vu du navigateur. `current` doit être le PREMIER appel
 * de l'API au chargement : c'est lui qui crée ou rattache l'entreprise à la première connexion.
 */
export interface CompanyApi {
  current(): Promise<Result<CompanyAccess, CompanyApiFailure>>;
  rename(name: string): Promise<Result<CompanyView, CompanyApiFailure>>;
  /** Règle « Laisser le CEO confier directement » (`PATCH /api/company { ceoAutoAssign }`). */
  setCeoAutoAssign(enabled: boolean): Promise<Result<CompanyView, CompanyApiFailure>>;
  /** Agents au travail en même temps (`PATCH /api/company { maxConcurrentAgents }`). */
  setAgentLimit(limit: number): Promise<Result<CompanyView, CompanyApiFailure>>;
}
