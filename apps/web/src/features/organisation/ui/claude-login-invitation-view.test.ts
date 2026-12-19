import { describe, expect, it } from "vitest";
import type { ClaudeLoginAccess } from "./claude-login-access";
import { claudeLoginInvitation } from "./claude-login-invitation-view";

const access = (overrides: Partial<ClaudeLoginAccess> = {}): ClaudeLoginAccess => ({
  connected: false,
  canStart: true,
  busy: false,
  failure: null,
  start: () => {},
  ...overrides,
});

describe("claudeLoginInvitation : l'invitation à se connecter dans le chat, la décision et la tâche (#216)", () => {
  it("Claude non connecté : « Se connecter à Claude » actif, « Renvoyer » désactivé jusqu'à la connexion", () => {
    expect(claudeLoginInvitation(access())).toEqual({
      login: { label: "Se connecter à Claude", disabled: false },
      resendDisabled: true,
      hint: "« Renvoyer » s'active dès que Claude est connecté.",
      manualHelp: null,
      failure: null,
      visible: true,
    });
  });

  it("connexion en cours : le bouton est désactivé et le dit", () => {
    expect(claudeLoginInvitation(access({ busy: true })).login).toEqual({
      label: "Connexion à Claude…",
      disabled: true,
    });
  });

  it("Claude connecté : plus de bouton de connexion, « Renvoyer » actif, rien à montrer", () => {
    expect(claudeLoginInvitation(access({ connected: true }))).toEqual({
      login: null,
      resendDisabled: false,
      hint: null,
      manualHelp: null,
      failure: null,
      visible: false,
    });
  });

  it("bridge ancien : pas de bouton, l'instruction texte, « Renvoyer » désactivé", () => {
    expect(claudeLoginInvitation(access({ canStart: false }))).toEqual({
      login: null,
      resendDisabled: true,
      hint: "« Renvoyer » s'active dès que Claude est connecté.",
      manualHelp:
        "Lancez « claude » puis « /login » dans un terminal, ou « Se reconnecter à Claude… » dans l'app de bureau.",
      failure: null,
      visible: true,
    });
  });

  it("sans lien avec la connexion (rien de branché) : rien n'est bloqué", () => {
    expect(claudeLoginInvitation(null)).toEqual({
      login: null,
      resendDisabled: false,
      hint: null,
      manualHelp: null,
      failure: null,
      visible: false,
    });
  });

  it("échec du lancement (terminal introuvable) : le message, et « Réessayer » actif", () => {
    const view = claudeLoginInvitation(access({ failure: "binary_not_found" }));
    expect(view.failure).toEqual({
      text: "Impossible d'ouvrir la connexion : le programme Claude est introuvable sur cet ordinateur. Réinstallez Open Space, puis réessayez.",
      command: null,
    });
    expect(view.login).toEqual({ label: "Réessayer", disabled: false });
    expect(view.resendDisabled).toBe(true);
  });

  it("échec du lancement (aucun terminal) : l'instruction « claude /login » à la main", () => {
    const view = claudeLoginInvitation(access({ failure: "no_terminal" }));
    expect(view.failure).toEqual({
      text: "Aucune fenêtre de terminal n'a pu s'ouvrir. Ouvrez un terminal sur cet ordinateur et lancez :",
      command: "claude /login",
    });
    expect(view.login?.label).toBe("Réessayer");
  });

  it("un échec périmé ne s'affiche pas une fois Claude connecté ni pendant une nouvelle tentative", () => {
    expect(
      claudeLoginInvitation(access({ failure: "no_terminal", connected: true })).failure,
    ).toBeNull();
    // Une nouvelle tentative remet la phase à « starting » : le pont n'envoie plus d'échec.
    expect(claudeLoginInvitation(access({ failure: null, busy: true })).failure).toBeNull();
  });
});
