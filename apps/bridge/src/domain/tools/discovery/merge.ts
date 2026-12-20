import { MAX_DISCOVERED_TOOL_ORIGINS, type ToolDiscoverySource } from "@open-space/shared/domain";
import type { ImportCandidate } from "./candidate";

/** D'où vient une entrée : la source (aujourd'hui toujours le registre des plugins). */
export interface DiscoveryOrigin {
  source: ToolDiscoverySource;
}

/** Candidat lu à un endroit précis. */
export interface CandidateOccurrence {
  candidate: ImportCandidate;
  origin: DiscoveryOrigin;
}

/** Entrée fusionnée : un candidat et toutes ses origines. */
export interface MergedCandidate {
  candidate: ImportCandidate;
  /** Au plus `MAX_DISCOVERED_TOOL_ORIGINS` origines (les premières rencontrées). */
  origins: DiscoveryOrigin[];
  /** Des origines ont été écartées au-delà du plafond. */
  originsTruncated: boolean;
}

const sameOrigin = (a: DiscoveryOrigin, b: DiscoveryOrigin): boolean => a.source === b.source;

/**
 * Fusionne les doublons par clé (`ImportCandidate.key` : même chemin de plugin) : l'ordre de première
 * apparition est conservé, les origines sont réunies sans doublon.
 */
export function mergeCandidates(occurrences: readonly CandidateOccurrence[]): MergedCandidate[] {
  const byKey = new Map<string, MergedCandidate>();
  for (const { candidate, origin } of occurrences) {
    const known = byKey.get(candidate.key);
    if (known === undefined) {
      byKey.set(candidate.key, { candidate, origins: [origin], originsTruncated: false });
      continue;
    }
    if (!known.origins.some((existing) => sameOrigin(existing, origin))) {
      if (known.origins.length < MAX_DISCOVERED_TOOL_ORIGINS) known.origins.push(origin);
      else known.originsTruncated = true;
    }
  }
  return [...byKey.values()];
}
