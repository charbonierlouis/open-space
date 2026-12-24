import type { Id } from "@open-space/shared/domain";
import { DEFAULT_AGENT_LIMIT, agentLimit } from "./agent-limit";
import { MAX_NAME_LENGTH, type Creation } from "./entity";
import { conflict, invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";

/** Nom d'une entreprise tant que son propriétaire ne l'a pas renommée. */
export const DEFAULT_COMPANY_NAME = "Mon entreprise";

/**
 * Entreprise : racine de cloisonnement. Bureaux, agents, tâches, profils personnalisés et journal
 * d'activité appartiennent chacun à une seule entreprise ; un utilisateur n'accède qu'à la sienne.
 *
 * `ownerUserId` est l'identifiant de l'utilisateur propriétaire (fourni par le port d'identité,
 * opaque pour le domaine). `null` : entreprise « héritée » des données d'avant les comptes, en attente
 * de son premier propriétaire (`claimLegacyCompany`).
 *
 * Évolution prévue, non implémentée : plusieurs membres. Elle ne touchera que `canAccess` (seul
 * point qui décide « cet utilisateur peut-il agir pour cette entreprise ? ») et l'ajout d'une liste
 * de membres ; aucun cas d'usage ni dépôt n'aura à changer.
 */
export interface Company {
  readonly id: Id;
  readonly name: string;
  readonly ownerUserId: string | null;
  /** Vrai si l'entreprise est née du rattachement des données d'avant les comptes. */
  readonly claimedLegacy: boolean;
  /**
   * Réglage « Laisser le CEO confier directement » (#88) : quand il est actif, le navigateur applique
   * la décision du CEO sans demander confirmation à l'utilisateur. Désactivé par défaut. Le serveur
   * ne fait que le stocker : la confirmation est une étape de l'interface, la décision reste
   * validée par `delegateCeoTask` dans les deux cas.
   */
  readonly ceoAutoAssign: boolean;
  /**
   * Nombre maximal d'agents au travail en même temps (#396), de 1 à 10. Appliqué par le serveur à
   * chaque répartition (`ClaimTasksForDispatch`) ; une baisse n'interrompt aucune tâche en cours.
   */
  readonly maxConcurrentAgents: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export function companyName(raw: string): Result<string, OrganisationError> {
  const name = raw.trim();
  if (name.length < 1 || name.length > MAX_NAME_LENGTH) {
    return invalid("name", `Ce champ doit contenir de 1 à ${MAX_NAME_LENGTH} caractères.`);
  }
  return ok(name);
}

function userId(raw: string): Result<string, OrganisationError> {
  return raw.trim() === "" ? invalid("ownerUserId", "Identifiant d'utilisateur requis.") : ok(raw);
}

/** Entreprise vide d'un nouvel utilisateur (nom par défaut, modifiable ensuite). */
export function createCompany(
  { id, now }: Creation,
  input: { readonly ownerUserId: string; readonly name?: string },
): Result<Company, OrganisationError> {
  const owner = userId(input.ownerUserId);
  if (!owner.ok) return owner;
  const name = companyName(input.name ?? DEFAULT_COMPANY_NAME);
  if (!name.ok) return name;
  return ok({
    id,
    name: name.value,
    ownerUserId: owner.value,
    claimedLegacy: false,
    ceoAutoAssign: false,
    maxConcurrentAgents: DEFAULT_AGENT_LIMIT,
    createdAt: now,
    updatedAt: now,
  });
}

/** Entreprise héritée : sans propriétaire, elle attend le premier compte qui se connecte. */
export function createLegacyCompany({ id, now }: Creation): Company {
  return {
    id,
    name: DEFAULT_COMPANY_NAME,
    ownerUserId: null,
    claimedLegacy: false,
    ceoAutoAssign: false,
    maxConcurrentAgents: DEFAULT_AGENT_LIMIT,
    createdAt: now,
    updatedAt: now,
  };
}

/** Rattache l'entreprise héritée à un compte. Refusé si elle a déjà un propriétaire. */
export function claimLegacyCompany(
  company: Company,
  ownerUserId: string,
  now: number,
): Result<Company, OrganisationError> {
  if (company.ownerUserId !== null) {
    return conflict("company_already_owned", "Cette entreprise a déjà un propriétaire.");
  }
  const owner = userId(ownerUserId);
  if (!owner.ok) return owner;
  return ok({ ...company, ownerUserId: owner.value, claimedLegacy: true, updatedAt: now });
}

export function renameCompany(
  company: Company,
  rawName: string,
  now: number,
): Result<Company, OrganisationError> {
  const name = companyName(rawName);
  if (!name.ok) return name;
  return ok({ ...company, name: name.value, updatedAt: now });
}

/** Modification d'une entreprise : au moins un champ. */
export interface CompanyChanges {
  readonly name?: string;
  readonly ceoAutoAssign?: boolean;
  readonly maxConcurrentAgents?: number;
}

/** Renomme et/ou règle l'entreprise, tout ou rien (une valeur invalide n'applique aucun changement). */
export function updateCompany(
  company: Company,
  changes: CompanyChanges,
  now: number,
): Result<Company, OrganisationError> {
  if (
    changes.name === undefined &&
    changes.ceoAutoAssign === undefined &&
    changes.maxConcurrentAgents === undefined
  ) {
    return invalid("name", "Au moins un champ à modifier est requis.");
  }
  let name = company.name;
  if (changes.name !== undefined) {
    const checked = companyName(changes.name);
    if (!checked.ok) return checked;
    name = checked.value;
  }
  let maxConcurrentAgents = company.maxConcurrentAgents;
  if (changes.maxConcurrentAgents !== undefined) {
    const checked = agentLimit(changes.maxConcurrentAgents);
    if (!checked.ok) return checked;
    maxConcurrentAgents = checked.value;
  }
  return ok({
    ...company,
    name,
    ceoAutoAssign: changes.ceoAutoAssign ?? company.ceoAutoAssign,
    maxConcurrentAgents,
    updatedAt: now,
  });
}

/**
 * Cet utilisateur peut-il agir pour cette entreprise ? Aujourd'hui : seulement son propriétaire
 * (l'entreprise héritée n'est accessible à personne tant qu'elle n'est pas rattachée).
 */
export function canAccess(company: Company, userId: string): boolean {
  return company.ownerUserId !== null && company.ownerUserId === userId;
}
