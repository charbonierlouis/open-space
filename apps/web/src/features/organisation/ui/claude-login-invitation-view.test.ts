import { describe, expect, it } from "vitest";
import type { ClaudeLoginAccess } from "./claude-login-access";
import { claudeLoginInvitation } from "./claude-login-invitation-view";

const access = (overrides: Partial<ClaudeLoginAccess> = {}): ClaudeLoginAccess => ({
  connected: false,
  canStart: true,
  busy: false,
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
    });
  });

  it("connexion en cours : le bouton est désactivé et le dit", () => {
    expect(claudeLoginInvitation(access({ busy: true })).login).toEqual({
      label: "Connexion à Claude…",
      disabled: true,
    });
  });

  it("Claude connecté : plus de bouton de connexion, « Renvoyer » actif", () => {
    expect(claudeLoginInvitation(access({ connected: true }))).toEqual({
      login: null,
      resendDisabled: false,
      hint: null,
      manualHelp: null,
    });
  });

  it("bridge ancien : pas de bouton, l'instruction texte, « Renvoyer » désactivé", () => {
    expect(claudeLoginInvitation(access({ canStart: false }))).toEqual({
      login: null,
      resendDisabled: true,
      hint: "« Renvoyer » s'active dès que Claude est connecté.",
      manualHelp:
        "Lancez « claude » puis « /login » dans un terminal, ou « Se reconnecter à Claude… » dans l'app de bureau.",
    });
  });

  it("sans lien avec la connexion (rien de branché) : rien n'est bloqué", () => {
    expect(claudeLoginInvitation(null)).toEqual({
      login: null,
      resendDisabled: false,
      hint: null,
      manualHelp: null,
    });
  });
});
