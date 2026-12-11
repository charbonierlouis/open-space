import { describe, expect, it } from "vitest";
import { toolFixture } from "../../../testing/organisation-fixtures";
import type { ToolRef } from "../domain/tool";
import { LinkFeaturedAfterCreation } from "./link-featured-after-creation";
import type { ToolLinkBridge } from "./tool-link-bridge";

const slack = toolFixture({ id: "slack", name: "Slack", url: "https://mcp.slack.com/mcp" });
const github = toolFixture({
  id: "github",
  name: "GitHub",
  url: "https://api.githubcopilot.com/mcp/",
});
const wiki = toolFixture({ id: "wiki", name: "Wiki", url: "https://wiki.example.com/mcp" });

function fakeLink() {
  const requested: ToolRef[] = [];
  const bridge: Pick<ToolLinkBridge, "link"> = {
    link: (tool) => {
      requested.push(tool);
      return true;
    },
  };
  return { bridge, requested };
}

describe("LinkFeaturedAfterCreation : la connexion part une fois l'entreprise créée", () => {
  it("ordinateur relié : la liaison de chaque connecteur proposé ajouté est demandée", () => {
    const { bridge, requested } = fakeLink();
    new LinkFeaturedAfterCreation(bridge).execute([slack, wiki, github], true);
    expect(requested.map((tool) => tool.id)).toEqual(["slack", "github"]);
  });

  it("ordinateur non relié : aucune liaison n'est demandée", () => {
    const { bridge, requested } = fakeLink();
    new LinkFeaturedAfterCreation(bridge).execute([slack], false);
    expect(requested).toEqual([]);
  });
});
