/* eslint-disable no-control-regex -- les expressions ciblent précisément les caractères de contrôle */
import {
  MAX_CEO_REASON_LENGTH,
  MAX_CEO_REFORMULATED_PROMPT_LENGTH,
  MAX_CEO_SUGGESTED_ROLE_LENGTH,
  type CeoDecision,
  type Id,
} from "@open-space/shared/domain";

/**
 * Caractères de contrôle (C0, DEL, C1, dont les retours à la ligne), de direction bidirectionnelle,
 * invisibles et séparateurs de ligne : ils permettraient de masquer ou d'inverser le texte du modèle
 * affiché à l'utilisateur.
 */
const CONTROL_OR_BIDI =
  /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu;

const marker = (char: string): string =>
  `[U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}]`;

/** Remplace les caractères de contrôle et de direction par un marqueur visible `[U+XXXX]`. */
export function neutralizeCeoText(text: string): string {
  return text.replace(CONTROL_OR_BIDI, marker);
}

export type CeoDecisionValidation =
  | { ok: true; decision: CeoDecision }
  /** `message` : texte du bridge, qui ne reprend jamais la réponse brute du modèle. */
  | { ok: false; message: string };

const refuse = (message: string): CeoDecisionValidation => ({ ok: false, message });

/**
 * Justification réservée à l'app (choix de l'utilisateur à la place du CEO) : le modèle ne doit pas
 * pouvoir la produire. Copie volontaire de `USER_CHOICE_REASON` côté web (pas d'import entre apps).
 */
const USER_CHOICE_REASON = "Choix de l'utilisateur, à la place de la proposition du CEO.";

/** Texte non vide, neutralisé puis borné (sans troncature) ; `null` si invalide. */
function boundedText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = neutralizeCeoText(value.trim());
  return text === "" || text.length > max ? null : text;
}

/**
 * Valide la réponse (non fiable) du modèle : schéma, bornes sans troncature, et pour `assign`
 * `agentId` ∈ équipe transmise. Les champs d'une autre sorte sont ignorés. `reason` et
 * `suggestedRole` sont neutralisés avant la vérification de leur borne (c'est le texte émis).
 */
export function validateCeoDecision(
  raw: unknown,
  teamAgentIds: readonly Id[],
): CeoDecisionValidation {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return refuse("la réponse du CEO n'est pas un objet");
  }
  const { kind, reason: rawReason } = raw as Record<string, unknown>;
  const reason = boundedText(rawReason, MAX_CEO_REASON_LENGTH);
  if (reason === null) return refuse("justification absente ou hors bornes");
  if (reason === USER_CHOICE_REASON) return refuse("justification réservée à l'utilisateur");

  if (kind === "assign") {
    const { agentId, reformulatedPrompt } = raw as Record<string, unknown>;
    if (typeof agentId !== "string" || !teamAgentIds.includes(agentId)) {
      return refuse("l'agent choisi ne fait pas partie de l'équipe");
    }
    if (reformulatedPrompt === undefined) {
      return { ok: true, decision: { kind, agentId, reason } };
    }
    if (typeof reformulatedPrompt !== "string") return refuse("consigne reformulée invalide");
    if (reformulatedPrompt.length > MAX_CEO_REFORMULATED_PROMPT_LENGTH) {
      return refuse("consigne reformulée trop longue");
    }
    if (reformulatedPrompt.trim() === "") return { ok: true, decision: { kind, agentId, reason } };
    return { ok: true, decision: { kind, agentId, reason, reformulatedPrompt } };
  }
  if (kind === "hire") {
    const suggestedRole = boundedText(
      (raw as Record<string, unknown>).suggestedRole,
      MAX_CEO_SUGGESTED_ROLE_LENGTH,
    );
    if (suggestedRole === null) return refuse("rôle à embaucher absent ou hors bornes");
    return { ok: true, decision: { kind, suggestedRole, reason } };
  }
  return refuse("sorte de décision inconnue");
}
