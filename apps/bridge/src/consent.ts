// Point d'entrée « accord local » pour la coque de bureau (#156) : types du port `LocalConsent` et
// règles de validation des identifiants, SANS la racine de composition (ni le SDK, ni `ws`) : la
// coque l'importe dans son processus principal. Réutilise le domaine, rien n'est dupliqué.
export type { LinkDecision, LocalConsent } from "./application/ports/local-consent";
export {
  environmentCredential,
  headerCredential,
  MAX_ENVIRONMENT_VARIABLES,
  // L'accord local ne saisit que des clés et des variables : jamais un identifiant `oauth`.
  type TypedCredential as Credential,
} from "./domain/tools/credential";
export type { LinkCollects, LinkPrompt } from "./domain/tools/link-prompt";
export {
  MAX_CLIENT_ID_LENGTH,
  MAX_CLIENT_SECRET_LENGTH,
  preregisteredOAuthClient,
  type PreregisteredOAuthClient,
} from "./domain/tools/oauth/preregistered-client";
export {
  CLEAR_STORED_CREDENTIAL_INPUT,
  MAX_PROMPT_LINE,
  MAX_PROMPT_LINES,
  MAX_PROMPT_QUESTION,
  MAX_PROMPT_TITLE,
  MAX_PROMPT_WARNING,
  MAX_PROMPT_WARNINGS,
} from "./domain/tools/link-prompt";
