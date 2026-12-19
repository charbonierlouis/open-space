import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ClaudeLoginHeaderView } from "./claude-login-panel";

const render = (button: Parameters<typeof ClaudeLoginHeaderView>[0]["button"]) =>
  renderToStaticMarkup(createElement(ClaudeLoginHeaderView, { button, onClick: () => {} }));

describe("ClaudeLoginHeaderView : le bouton d'en-tête (#216)", () => {
  it("sans échec : un bouton, aucune alerte", () => {
    const html = render({ label: "Se connecter à Claude", failure: null });
    expect(html).toContain("Se connecter à Claude");
    expect(html).not.toContain('role="alert"');
  });

  it("échec du lancement : « Réessayer » et une alerte avec la raison et la commande", () => {
    const html = render({
      label: "Réessayer la connexion à Claude",
      failure: {
        tone: "warning",
        title: "Connectez Claude à la main",
        body: "Aucune fenêtre de terminal n'a pu s'ouvrir.",
        command: "claude /login",
      },
    });
    expect(html).toContain("Réessayer la connexion à Claude");
    expect(html).toMatch(/role="alert"/);
    expect(html).toContain("Connectez Claude à la main");
    expect(html).toContain("claude /login");
    // Le bouton est relié à l'alerte pour les lecteurs d'écran.
    expect(html).toMatch(/aria-describedby="([^"]+)"[\s\S]*id="\1"/);
  });

  it("introuvable : l'alerte dit quoi faire, sans commande", () => {
    const html = render({
      label: "Réessayer la connexion à Claude",
      failure: { tone: "error", title: "Impossible d'ouvrir", body: "Introuvable.", command: null },
    });
    expect(html).toContain("Introuvable.");
    expect(html).not.toContain("<code");
  });
});
