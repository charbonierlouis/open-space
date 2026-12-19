import { describe, expect, it } from "vitest";
import type { ClaudeLoginState } from "../application/start-claude-login";
import type { ClaudeSignIn } from "../domain/claude-sign-in";
import {
  CLAUDE_LOGIN_LABEL,
  claudeConnectedToast,
  claudeLoginButton,
  claudeLoginPanel,
  type ClaudeLoginContext,
} from "./claude-login-view";

const idle: ClaudeLoginState = { phase: "idle" };
const context = (overrides: Partial<ClaudeLoginContext> = {}): ClaudeLoginContext => ({
  linked: true,
  signIn: "signed_out" as ClaudeSignIn,
  login: idle,
  supported: true,
  ...overrides,
});

describe("claudeLoginPanel : l'encart de la fenêtre de connexion (#216)", () => {
  it("Claude non connecté : propose « Se connecter à Claude » et rassure sur le mot de passe", () => {
    expect(CLAUDE_LOGIN_LABEL).toBe("Se connecter à Claude");
    expect(claudeLoginPanel(context())).toEqual({
      kind: "offer",
      title: "Claude n'est pas connecté sur cet ordinateur",
      body: "Les agents ne peuvent pas travailler tant que Claude n'est pas connecté. Une fenêtre de connexion va s'ouvrir sur votre ordinateur.",
      action: "Se connecter à Claude",
      reassurance:
        "Votre mot de passe est saisi uniquement sur la page officielle de Claude, jamais dans Open Space.",
    });
  });

  it("rien à montrer si Claude est connecté, inconnu, ou si l'ordinateur n'est pas relié", () => {
    expect(claudeLoginPanel(context({ signIn: "signed_in" }))).toBeNull();
    expect(claudeLoginPanel(context({ signIn: "unknown" }))).toBeNull();
    expect(claudeLoginPanel(context({ linked: false }))).toBeNull();
  });

  it("connexion en cours : terminer sur l'ordinateur, vérification toutes les 10 secondes", () => {
    expect(claudeLoginPanel(context({ login: { phase: "waiting" } }))).toEqual({
      kind: "waiting",
      title: "Terminez la connexion sur votre ordinateur",
      body: "Une fenêtre de terminal vient de s'ouvrir. Suivez ses instructions : votre navigateur affichera la page de connexion de Claude.",
      hint: "On vérifie toutes les 10 secondes…",
      footnote:
        "Au bout de 5 minutes sans connexion, la vérification s'arrête et le bouton « Se connecter à Claude » revient.",
    });
    expect(claudeLoginPanel(context({ login: { phase: "starting" } }))).toMatchObject({
      kind: "starting",
    });
  });

  it("binaire introuvable : un message sans chemin ni erreur brute, et « Réessayer »", () => {
    expect(
      claudeLoginPanel(context({ login: { phase: "failed", reason: "binary_not_found" } })),
    ).toEqual({
      kind: "failed",
      tone: "error",
      title: "Impossible d'ouvrir la connexion à Claude",
      body: "Le programme Claude est introuvable sur cet ordinateur. Réinstallez Open Space (ou les dépendances du projet), puis réessayez.",
      command: null,
      retry: "Réessayer",
    });
  });

  it("aucun terminal : la commande `claude /login` à lancer à la main, et « Réessayer »", () => {
    expect(
      claudeLoginPanel(context({ login: { phase: "failed", reason: "no_terminal" } })),
    ).toEqual({
      kind: "failed",
      tone: "warning",
      title: "Connectez Claude à la main",
      body: "Aucune fenêtre de terminal n'a pu s'ouvrir. Ouvrez un terminal sur cet ordinateur et lancez :",
      command: "claude /login",
      retry: "Réessayer",
    });
  });

  it("bridge ancien (version < 25) : l'instruction texte actuelle, sans bouton", () => {
    const view = claudeLoginPanel(context({ supported: false }));
    expect(view).toEqual({
      kind: "manual",
      title: "Claude n'est pas connecté sur cet ordinateur",
      body: "Lancez « claude » puis « /login » dans un terminal, ou « Se reconnecter à Claude… » dans l'app de bureau.",
      note: "Pas de bouton : la version de l'ordinateur ne sait pas encore ouvrir la connexion. Mettre à jour Open Space l'ajoute.",
    });
  });

  it("connecté : l'encart disparaît (la notification prend le relais)", () => {
    expect(
      claudeLoginPanel(context({ signIn: "signed_in", login: { phase: "connected" } })),
    ).toBeNull();
  });
});

describe("claudeLoginButton : le bouton à côté de la pastille (#216)", () => {
  it("visible quand Claude n'est pas connecté et que le bridge sait ouvrir la connexion", () => {
    expect(claudeLoginButton(context())).toEqual({ label: "Se connecter à Claude", failure: null });
  });

  it("échec du lancement : le bouton devient « Réessayer » et porte la raison (#216)", () => {
    expect(
      claudeLoginButton(context({ login: { phase: "failed", reason: "no_terminal" } })),
    ).toEqual({
      label: "Réessayer la connexion à Claude",
      failure: {
        tone: "warning",
        title: "Connectez Claude à la main",
        body: "Aucune fenêtre de terminal n'a pu s'ouvrir. Ouvrez un terminal sur cet ordinateur et lancez :",
        command: "claude /login",
      },
    });
    expect(
      claudeLoginButton(context({ login: { phase: "failed", reason: "binary_not_found" } }))
        ?.failure,
    ).toMatchObject({ tone: "error", command: null });
  });

  it.each([
    ["connexion en cours", context({ login: { phase: "waiting" } })],
    ["ouverture en cours", context({ login: { phase: "starting" } })],
    ["Claude connecté", context({ signIn: "signed_in" })],
    ["état inconnu", context({ signIn: "unknown" })],
    ["ordinateur non relié", context({ linked: false })],
    ["bridge ancien", context({ supported: false })],
  ])("masqué : %s", (_name, ctx) => {
    expect(claudeLoginButton(ctx)).toBeNull();
  });
});

describe("claudeConnectedToast : « Claude est connecté » (#216)", () => {
  it("annonce la connexion détectée", () => {
    expect(claudeConnectedToast({ phase: "connected" })).toEqual({
      title: "Claude est connecté",
      detail: "Vos agents peuvent reprendre le travail.",
    });
  });

  it("rien dans les autres phases", () => {
    expect(claudeConnectedToast(idle)).toBeNull();
    expect(claudeConnectedToast({ phase: "waiting" })).toBeNull();
  });
});
