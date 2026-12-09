import { describe, expect, it } from "vitest";
import {
  AFTER_SIGN_UP_PATH,
  CLERK_REDIRECTS,
  decideAccess,
  SIGN_IN_PATH,
  SIGN_UP_PATH,
  WELCOME_PATH,
} from "./access-decision";

const allow = { kind: "allow" };
const toSignIn = { kind: "redirect", to: SIGN_IN_PATH };

describe("decideAccess : qui voit quelle page", () => {
  it("Clerk, sans session : toute page protégée renvoie vers la connexion", () => {
    for (const pathname of ["/une-page", "/offices/x"]) {
      expect(decideAccess({ mode: "clerk", pathname, signedIn: false })).toEqual(toSignIn);
    }
  });

  it("Clerk, avec session : les pages s'affichent", () => {
    expect(decideAccess({ mode: "clerk", pathname: "/", signedIn: true })).toEqual(allow);
  });

  it("Clerk : connexion et inscription restent accessibles sans session", () => {
    expect(decideAccess({ mode: "clerk", pathname: SIGN_IN_PATH, signedIn: false })).toEqual(allow);
    expect(
      decideAccess({ mode: "clerk", pathname: `${SIGN_IN_PATH}/factor-one`, signedIn: false }),
    ).toEqual(allow);
    expect(decideAccess({ mode: "clerk", pathname: SIGN_UP_PATH, signedIn: false })).toEqual(allow);
  });

  it("jamais de redirection pour /api/* : les routes répondent elles-mêmes 401 en JSON", () => {
    for (const mode of ["clerk", "dev-user", "unconfigured"] as const) {
      expect(decideAccess({ mode, pathname: "/api/company", signedIn: false })).toEqual(allow);
      expect(decideAccess({ mode, pathname: "/api/tasks/abc", signedIn: false })).toEqual(allow);
    }
  });

  it("sans clés, toute page mène à la page « Configurez Clerk » (la connexion)", () => {
    expect(decideAccess({ mode: "unconfigured", pathname: "/", signedIn: false })).toEqual(
      toSignIn,
    );
    expect(decideAccess({ mode: "unconfigured", pathname: SIGN_IN_PATH, signedIn: false })).toEqual(
      allow,
    );
    expect(decideAccess({ mode: "unconfigured", pathname: SIGN_UP_PATH, signedIn: false })).toEqual(
      toSignIn,
    );
  });

  it("développement sans Clerk : toutes les pages s'affichent ; connexion et inscription renvoient à l'accueil", () => {
    expect(decideAccess({ mode: "dev-user", pathname: "/", signedIn: false })).toEqual(allow);
    expect(decideAccess({ mode: "dev-user", pathname: SIGN_IN_PATH, signedIn: false })).toEqual({
      kind: "redirect",
      to: "/",
    });
    expect(decideAccess({ mode: "dev-user", pathname: SIGN_UP_PATH, signedIn: false })).toEqual({
      kind: "redirect",
      to: "/",
    });
  });

  it("un chemin voisin n'est pas une page de connexion (/connexions)", () => {
    expect(decideAccess({ mode: "clerk", pathname: "/connexions", signedIn: false })).toEqual(
      toSignIn,
    );
  });

  it("/relier est publique dans tous les modes : aucune redirection serveur ne doit toucher cette route (le fragment du lien serait reporté sur la cible)", () => {
    for (const mode of ["clerk", "unconfigured", "dev-user"] as const) {
      expect(decideAccess({ mode, pathname: "/relier", signedIn: false })).toEqual(allow);
    }
  });

  it("un chemin voisin n'est pas /relier (/reliers reste protégé)", () => {
    expect(decideAccess({ mode: "clerk", pathname: "/reliers", signedIn: false })).toEqual(
      toSignIn,
    );
  });

  it("Clerk, sans session : `/` (et seulement `/`) est réécrite vers la landing page, sans redirection", () => {
    expect(decideAccess({ mode: "clerk", pathname: "/", signedIn: false })).toEqual({
      kind: "rewrite",
      to: WELCOME_PATH,
    });
    expect(decideAccess({ mode: "clerk", pathname: "/une-page", signedIn: false })).toEqual(
      toSignIn,
    );
  });

  it("Clerk, avec session : `/` reste l'application", () => {
    expect(decideAccess({ mode: "clerk", pathname: "/", signedIn: true })).toEqual(allow);
  });

  it("la landing page est publique dans tous les modes, avec ou sans session", () => {
    for (const mode of ["clerk", "unconfigured", "dev-user"] as const) {
      for (const signedIn of [true, false]) {
        expect(decideAccess({ mode, pathname: WELCOME_PATH, signedIn })).toEqual(allow);
      }
    }
  });

  it("sans Clerk, `/` n'est pas réécrite : elle mène à « Configurez Clerk » ; en développement elle reste l'application", () => {
    expect(decideAccess({ mode: "unconfigured", pathname: "/", signedIn: false })).toEqual(
      toSignIn,
    );
    expect(decideAccess({ mode: "dev-user", pathname: "/", signedIn: false })).toEqual(allow);
  });

  it("/bienvenues, chemin voisin de la landing page, reste protégé par la connexion", () => {
    expect(decideAccess({ mode: "clerk", pathname: `${WELCOME_PATH}s`, signedIn: false })).toEqual(
      toSignIn,
    );
  });

  it("AFTER_SIGN_UP_PATH vaut /relier (écran de téléchargement)", () => {
    expect(AFTER_SIGN_UP_PATH).toBe("/relier");
  });

  it("réglages de redirection donnés à ClerkProvider : l'inscription mène à /relier, la connexion à l'application", () => {
    expect(CLERK_REDIRECTS).toEqual({
      signInFallbackRedirectUrl: "/",
      signUpFallbackRedirectUrl: AFTER_SIGN_UP_PATH,
    });
  });
});
