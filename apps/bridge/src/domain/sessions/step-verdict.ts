import {
  MAX_STEP_VERDICT_COMMENT_LENGTH,
  MISSING_VERDICT_COMMENT,
  STEP_OUTCOMES,
  type StepOutcome,
  type StepVerdict,
} from "@open-space/shared/domain";
import { neutralizeControlCharacters } from "../text/neutralize";

/** Nom du serveur MCP en processus qui porte l'outil de verdict. */
export const VERDICT_SERVER_NAME = "open_space";

/** Nom de l'outil de verdict tel que le voit l'agent. */
export const VERDICT_TOOL_NAME_SHORT = "submit_verdict";

/** Nom complet (préfixé par le moteur) de l'outil de verdict, utilisé par la garde et `allowedTools`. */
export const VERDICT_TOOL_NAME = `mcp__${VERDICT_SERVER_NAME}__${VERDICT_TOOL_NAME_SHORT}`;

/**
 * Consigne ajoutée au prompt système d'une étape de contrôle : l'agent doit rendre son verdict par
 * l'outil, et peut le rappeler pour se raviser (le dernier verdict valide fait foi).
 */
export const VERDICT_INSTRUCTIONS = `Cette étape est un contrôle : avant de terminer, appelle l'outil « ${VERDICT_TOOL_NAME_SHORT} » avec verdict "ok" (c'est bon) ou "ko" (ce n'est pas bon) et un commentaire (justification, ou remarques à corriger). Sans verdict, ton contrôle compte comme un échec. Tu peux rappeler l'outil pour te raviser : le dernier verdict valide fait foi. Ton compte rendu final reste libre.`;

export type StepVerdictValidation =
  | { ok: true; verdict: StepVerdict }
  /** `message` : texte du bridge pour l'agent, qui ne reprend jamais son texte. */
  | { ok: false; message: string };

const refuse = (message: string): StepVerdictValidation => ({ ok: false, message });

function isOutcome(value: unknown): value is StepOutcome {
  return typeof value === "string" && (STEP_OUTCOMES as readonly string[]).includes(value);
}

/**
 * Valide l'entrée (non fiable) de l'outil de verdict. Commentaire : rogné, `\r\n` → `\n`, autres
 * caractères de contrôle et de direction neutralisés, non vide, au plus
 * `MAX_STEP_VERDICT_COMMENT_LENGTH` caractères APRÈS neutralisation, jamais tronqué.
 */
export function validateStepVerdict(raw: unknown): StepVerdictValidation {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return refuse("L'entrée du verdict doit être un objet { verdict, comment }.");
  }
  const { verdict, comment } = raw as Record<string, unknown>;
  if (!isOutcome(verdict)) {
    return refuse('Le champ « verdict » doit valoir "ok" ou "ko".');
  }
  if (typeof comment !== "string") {
    return refuse("Le champ « comment » doit être un texte.");
  }
  const text = neutralizeControlCharacters(comment.replace(/\r\n/g, "\n").trim(), {
    keepNewlines: true,
  });
  if (text === "") {
    return refuse("Le champ « comment » ne doit pas être vide : justifie ton verdict.");
  }
  if (text.length > MAX_STEP_VERDICT_COMMENT_LENGTH) {
    return refuse(
      `Le champ « comment » dépasse ${MAX_STEP_VERDICT_COMMENT_LENGTH} caractères : raccourcis-le puis rappelle l'outil.`,
    );
  }
  return {
    ok: true,
    verdict:
      verdict === "ok"
        ? { outcome: "ok", comment: text, missing: false }
        : { outcome: "ko", comment: text, missing: false },
  };
}

/** Verdict d'une étape de contrôle terminée sans verdict valide : KO « manquant », jamais OK. */
export function missingVerdict(): StepVerdict {
  return { outcome: "ko", comment: MISSING_VERDICT_COMMENT, missing: true };
}
