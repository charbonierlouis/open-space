import {
  MAX_STEP_VERDICT_COMMENT_LENGTH,
  MISSING_VERDICT_COMMENT,
  STEP_OUTCOMES,
  type StepKind,
  type StepOutcome,
  type StepVerdict,
} from "@open-space/shared/domain";

const MISSING_VERDICT: StepVerdict = {
  outcome: "ko",
  comment: MISSING_VERDICT_COMMENT,
  missing: true,
};

/**
 * Lit le verdict d'une fin d'étape reçue d'un bridge (valeur non fiable). Absent : `undefined`
 * (étape de travail). Mal formé : KO « manquant », **jamais un OK** (un contrôle illisible ne
 * passe pas). Le verdict rendu est reconstruit champ par champ : rien d'autre n'est conservé.
 */
export function readStepVerdict(raw: unknown): StepVerdict | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ...MISSING_VERDICT };
  const { outcome, comment, missing } = raw as Record<string, unknown>;
  if (typeof outcome !== "string" || !STEP_OUTCOMES.includes(outcome as StepOutcome)) {
    return { ...MISSING_VERDICT };
  }
  if (typeof comment !== "string" || comment.length > MAX_STEP_VERDICT_COMMENT_LENGTH) {
    return { ...MISSING_VERDICT };
  }
  if (typeof missing !== "boolean") return { ...MISSING_VERDICT };
  if (outcome === "ok") {
    return missing ? { ...MISSING_VERDICT } : { outcome: "ok", comment, missing: false };
  }
  return { outcome: "ko", comment, missing };
}

/**
 * Verdict retenu pour une fin d'étape, selon sa sorte (#72) : un **contrôle** sans verdict est un
 * KO « manquant » (il ne passe jamais par défaut) ; une étape de **travail** n'a jamais de verdict,
 * même si le bridge en envoie un. Le moteur de workflow (#73) décide de la suite à partir d'ici.
 */
export function checkOutcome(
  stepKind: StepKind,
  verdict: StepVerdict | undefined,
): StepVerdict | undefined {
  if (stepKind === "work") return undefined;
  return verdict ?? { ...MISSING_VERDICT };
}
