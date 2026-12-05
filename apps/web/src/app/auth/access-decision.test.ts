import { describe, expect, it } from "vitest";
import { decideAccess, SIGN_IN_PATH, SIGN_UP_PATH } from "./access-decision";

const allow = { kind: "allow" };
const toSignIn = { kind: "redirect", to: SIGN_IN_PATH };

describe("decideAccess : qui voit quelle page", () => {
  it("Clerk, sans session : toute page protégée renvoie vers la connexion", () => {
    for (const pathname of ["/", "/une-page", "/offices/x"]) {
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
});
