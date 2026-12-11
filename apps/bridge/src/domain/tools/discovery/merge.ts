import { MAX_DISCOVERED_TOOL_ORIGINS, type ToolDiscoverySource } from "@open-space/shared/domain";
import type { ImportCandidate } from "./candidate";

/** D'où vient une entrée : la source, et le NOM du projet (jamais son chemin) pour un projet. */
export interface DiscoveryOrigin {
  source: ToolDiscoverySource;
  project?: string;
}

/** Candidat lu à un endroit précis ; `locator` sert à relire la source (rangement des secrets). */
export interface CandidateOccurrence<L> {
  candidate: ImportCandidate;
  origin: DiscoveryOrigin;
  locator: L;
}

/** Entrée fusionnée : un candidat, toutes ses origines et tous les endroits où il a été lu. */
export interface MergedCandidate<L> {
  candidate: ImportCandidate;
  /** Au plus `MAX_DISCOVERED_TOOL_ORIGINS` origines (les premières rencontrées). */
  origins: DiscoveryOrigin[];
  /** Des origines ont été écartées au-delà du plafond. */
  originsTruncated: boolean;
  locators: L[];
}

const sameOrigin = (a: DiscoveryOrigin, b: DiscoveryOrigin): boolean =>
  a.source === b.source && a.project === b.project;

/**
 * Fusionne les doublons entre sources par clé (`ImportCandidate.key` : même URL nettoyée, quel que soit le transport, même
 * commande, même chemin de plugin) : l'ordre de première apparition et le premier candidat (donc ses
 * secrets) sont conservés, les origines sont réunies sans doublon.
 */
export function mergeCandidates<L>(
  occurrences: readonly CandidateOccurrence<L>[],
): MergedCandidate<L>[] {
  const byKey = new Map<string, MergedCandidate<L>>();
  for (const { candidate, origin, locator } of occurrences) {
    const known = byKey.get(candidate.key);
    if (known === undefined) {
      byKey.set(candidate.key, {
        candidate,
        origins: [origin],
        originsTruncated: false,
        locators: [locator],
      });
      continue;
    }
    if (!known.origins.some((existing) => sameOrigin(existing, origin))) {
      if (known.origins.length < MAX_DISCOVERED_TOOL_ORIGINS) known.origins.push(origin);
      else known.originsTruncated = true;
    }
    known.locators.push(locator);
  }
  return [...byKey.values()];
}
