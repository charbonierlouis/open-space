import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentLivePanel } from "./agent-live-panel";
import { agentLiveView } from "./agent-live-view";

const panel = (notStarted: boolean) =>
  renderToStaticMarkup(
    createElement(AgentLivePanel, {
      name: "Camille",
      view: agentLiveView({
        agentId: "a1",
        name: "Camille",
        officeName: "Studio Web",
        tasks: [
          {
            id: "t1",
            title: "Page d'accueil",
            description: "Refais le haut",
            status: "in_progress",
            agentId: "a1",
            updatedAt: 0,
            notStarted,
          },
        ],
        activity: undefined,
        now: 0,
        linked: true,
      }),
      entries: [],
      onViewTasks: () => {},
      onAssignTask: () => {},
      onInterrupt: () => null,
    }),
  );

describe("AgentLivePanel : « Interrompre » (#467)", () => {
  it("absent avant le démarrage, la tâche restant consultable", () => {
    expect(panel(true)).not.toContain("Interrompre");
    expect(panel(true)).toContain("Voir dans les tâches");
  });

  it("présent une fois la session démarrée", () => {
    expect(panel(false)).toContain("Interrompre");
  });
});
