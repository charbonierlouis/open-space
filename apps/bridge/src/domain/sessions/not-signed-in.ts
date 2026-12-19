// Claude n'est pas connecté sur l'ordinateur (#216) : identifiants absents, expirés ou refusés.
// Règle de classification pure : elle lit le texte d'une erreur du SDK ou de la CLI et ne le
// retransmet jamais (le site ne reçoit que le message du bridge).

/** Message adressé à l'utilisateur à la place de l'erreur brute (texte du bridge, en français). */
export const NOT_SIGNED_IN_MESSAGE = "Claude n'est pas connecté sur cet ordinateur";

/**
 * Formulations connues d'un défaut d'identifiants : « Not logged in · Please run /login »,
 * « Invalid API key », « OAuth token has expired », erreurs 401 d'authentification…
 */
const NOT_SIGNED_IN_PATTERNS: readonly RegExp[] = [
  /not logged in/i,
  /please run \/login/i,
  /invalid api key/i,
  /missing api key/i,
  /invalid x-api-key/i,
  /oauth token has expired/i,
  /authentication[_ ]failed/i,
  /authentication_error/i,
  /failed to authenticate/i,
  /invalid authentication credentials/i,
];

/** Vrai si le texte décrit un défaut d'identifiants Claude. */
export function isNotSignedInText(text: string): boolean {
  return NOT_SIGNED_IN_PATTERNS.some((pattern) => pattern.test(text));
}

/** Levée par un adapter qui a reconnu un défaut d'identifiants (le message est celui du bridge). */
export class ClaudeNotSignedInError extends Error {
  constructor() {
    super(NOT_SIGNED_IN_MESSAGE);
    this.name = "ClaudeNotSignedInError";
  }
}

/** Vrai pour l'erreur typée, une `Error` dont le message est reconnu, ou un texte reconnu. */
export function isNotSignedInError(error: unknown): boolean {
  if (error instanceof ClaudeNotSignedInError) return true;
  if (error instanceof Error) return isNotSignedInText(error.message);
  return typeof error === "string" && isNotSignedInText(error);
}
