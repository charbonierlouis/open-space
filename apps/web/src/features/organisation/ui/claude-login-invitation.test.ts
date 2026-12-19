import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ClaudeLoginAccessProvider, type ClaudeLoginAccess } from "./claude-login-access";
import { ClaudeLoginBox, ClaudeLoginCta } from "./claude-login-invitation";

const access = (overrides: Partial<ClaudeLoginAccess> = {}): ClaudeLoginAccess => ({
  connected: false,
  canStart: true,
  busy: false,
  failure: null,
  start: () => {},
  ...overrides,
});

const within = (value: ClaudeLoginAccess | null, child: ReactNode) =>
  renderToStaticMarkup(
    value === null
      ? createElement("div", null, child)
      : createElement(ClaudeLoginAccessProvider, { value, children: child }),
  );

describe("ClaudeLoginCta : l'invitation dans le chat, la décision et la tâche (#216)", () => {
  it("échec du lancement : une alerte avec le message et « Réessayer »", () => {
    const html = within(access({ failure: "no_terminal" }), createElement(ClaudeLoginCta));
    expect(html).toMatch(/role="alert"/);
    expect(html).toContain("Aucune fenêtre de terminal");
    expect(html).toContain("claude /login");
    expect(html).toContain("Réessayer");
  });

  it("terminal introuvable : le message dit de réinstaller, sans commande", () => {
    const html = within(access({ failure: "binary_not_found" }), createElement(ClaudeLoginCta));
    expect(html).toContain("introuvable");
    expect(html).not.toContain("claude /login");
  });

  it("sans échec : aucune alerte", () => {
    expect(within(access(), createElement(ClaudeLoginCta))).not.toContain('role="alert"');
  });

  it("connexion en cours : aria-disabled (le focus clavier reste) et annonce vocale, jamais disabled", () => {
    const html = within(access({ busy: true }), createElement(ClaudeLoginCta));
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toMatch(/<button[^>]* disabled/);
    expect(html).toMatch(/role="status"[^>]*>[^<]*Connexion à Claude/);
  });

  it("le bouton peut être relié au titre de sa carte (aria-describedby)", () => {
    const html = within(access(), createElement(ClaudeLoginCta, { describedBy: "titre-carte" }));
    expect(html).toContain('aria-describedby="titre-carte"');
  });
});

describe("ClaudeLoginBox : l'encart ambre n'existe que s'il a quelque chose à montrer (#216)", () => {
  const box = (value: ClaudeLoginAccess | null) =>
    within(value, createElement(ClaudeLoginBox, { className: "encart" }));

  it("Claude connecté : aucun conteneur vide", () => {
    expect(box(access({ connected: true }))).not.toContain("encart");
  });

  it("sans lien branché : rien", () => {
    expect(box(null)).not.toContain("encart");
  });

  it("Claude non connecté : le conteneur et le bouton", () => {
    const html = box(access());
    expect(html).toContain("encart");
    expect(html).toContain("Se connecter à Claude");
  });

  it("bridge ancien : le conteneur porte l'instruction texte", () => {
    expect(box(access({ canStart: false }))).toContain("claude » puis « /login");
  });
});
