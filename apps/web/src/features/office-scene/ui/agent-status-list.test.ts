import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentStatusList } from "./agent-status-list";

describe("AgentStatusList : la vue 3D lue par un lecteur d'écran", () => {
  it("annonce « Prénom, libellé » pour chaque agent", () => {
    const html = renderToStaticMarkup(
      createElement(AgentStatusList, {
        entries: [{ agentId: "a", name: "Lina", text: "Attend votre accord" }],
      }),
    );
    expect(html).toContain("<li>Lina, Attend votre accord</li>");
    expect(html).toContain('aria-label="État des agents"');
  });

  it("rien à annoncer sans agent", () => {
    expect(renderToStaticMarkup(createElement(AgentStatusList, { entries: [] }))).toBe("");
  });
});
