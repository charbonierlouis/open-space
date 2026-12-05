import type { AuthMode } from "./auth-mode";

export const SIGN_IN_PATH = "/connexion";
export const SIGN_UP_PATH = "/inscription";
/**
 * Page de liaison automatique (#80) : publique dans tous les modes. Une redirection 307 sans
 * fragment dans `Location` reporterait le fragment (le code de lien) sur la cible : aucune
 * redirection serveur ne doit toucher cette route.
 */
export const LINK_PATH = "/relier";

export type AccessDecision =
  { readonly kind: "allow" } | { readonly kind: "redirect"; readonly to: string };

const ALLOW: AccessDecision = { kind: "allow" };
const redirectTo = (to: string): AccessDecision => ({ kind: "redirect", to });

const isUnder = (pathname: string, base: string) =>
  pathname === base || pathname.startsWith(`${base}/`);

/**
 * Qui voit quelle page (fonction pure, appliquée par le proxy). Les routes `/api/*` ne sont
 * jamais redirigées : elles répondent elles-mêmes 401 en JSON, le proxy ne fait qu'initialiser
 * Clerk pour que `auth()` y fonctionne.
 */
export function decideAccess(input: {
  mode: AuthMode;
  pathname: string;
  signedIn: boolean;
}): AccessDecision {
  const { mode, pathname, signedIn } = input;
  if (isUnder(pathname, "/api") || isUnder(pathname, LINK_PATH)) return ALLOW;
  const signInPage = isUnder(pathname, SIGN_IN_PATH);
  const signUpPage = isUnder(pathname, SIGN_UP_PATH);
  switch (mode) {
    case "dev-user":
      // Pas de compte à créer ni de session à ouvrir : tout est déjà ouvert.
      return signInPage || signUpPage ? redirectTo("/") : ALLOW;
    case "unconfigured":
      // Aucune donnée : toute page mène à « Configurez Clerk » (servie par la page de connexion).
      return signInPage ? ALLOW : redirectTo(SIGN_IN_PATH);
    case "clerk":
      return signedIn || signInPage || signUpPage ? ALLOW : redirectTo(SIGN_IN_PATH);
  }
}
