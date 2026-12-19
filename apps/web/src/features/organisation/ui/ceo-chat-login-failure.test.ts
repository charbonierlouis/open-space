import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ClaudeLoginFailure } from "./ceo-chat-thread";

describe("ClaudeLoginFailure : l'encart d'échec du chat du CEO (#216)", () => {
  it("est une alerte annoncée aux lecteurs d'écran", () => {
    const html = renderToStaticMarkup(
      createElement(ClaudeLoginFailure, {
        title: "Claude n'est pas connecté",
        detail: "Connectez-le puis renvoyez le message.",
        retryLabel: "Renvoyer le message",
        onRetry: () => {},
      }),
    );
    expect(html).toMatch(/^<div role="alert"/);
    expect(html).toContain("Claude n&#x27;est pas connecté");
  });
});
