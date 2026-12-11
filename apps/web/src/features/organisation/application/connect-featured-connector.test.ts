import { describe, expect, it } from "vitest";
import { toolFixture } from "../../../testing/organisation-fixtures";
import { FEATURED_CONNECTORS } from "../domain/catalogue/featured-connectors";
import type { ToolRef } from "../domain/tool";
import { FakeToolsApi } from "../infrastructure/fake-tools-api";
import { ConnectFeaturedConnector } from "./connect-featured-connector";
import type { ToolLinkBridge } from "./tool-link-bridge";

const slack = FEATURED_CONNECTORS[0]!;

/** Double du lien bridge : retient les demandes de liaison. */
function fakeLink(accepts = true) {
  const requested: ToolRef[] = [];
  const link: Pick<ToolLinkBridge, "link"> = {
    link: (tool) => {
      requested.push(tool);
      return accepts;
    },
  };
  return { link, requested };
}

describe("ConnectFeaturedConnector : ajouter puis demander la liaison, en un geste", () => {
  it("ajoute le connecteur à l'entreprise puis demande sa liaison", async () => {
    const tools = new FakeToolsApi();
    const { link, requested } = fakeLink();
    const outcome = await new ConnectFeaturedConnector(tools, link).execute(slack);
    expect(outcome).toMatchObject({ ok: true, linkRequested: true, tool: { id: "slack" } });
    const listed = await tools.list();
    expect(listed.ok && listed.value.map((tool) => tool.id)).toEqual(["slack"]);
    expect(requested.map((tool) => tool.id)).toEqual(["slack"]);
  });

  it("un refus de l'ajout est rendu tel quel, et la liaison n'est pas demandée", async () => {
    const failure = { kind: "unavailable" } as const;
    const { link, requested } = fakeLink();
    const outcome = await new ConnectFeaturedConnector(new FakeToolsApi([], failure), link).execute(
      slack,
    );
    expect(outcome).toEqual({ ok: false, error: failure });
    expect(requested).toEqual([]);
  });

  it("déjà ajouté (réessai) : pas de second ajout, la liaison est redemandée", async () => {
    const existing = toolFixture({ id: "slack", name: "Slack", url: slack.url });
    const tools = new FakeToolsApi([existing]);
    const { link, requested } = fakeLink();
    const outcome = await new ConnectFeaturedConnector(tools, link).execute(slack, existing);
    expect(outcome).toMatchObject({ ok: true, linkRequested: true });
    expect(requested).toEqual([existing]);
    const listed = await tools.list();
    expect(listed.ok && listed.value).toHaveLength(1);
  });

  it("bridge injoignable : le connecteur est ajouté, mais la liaison n'est pas partie", async () => {
    const { link } = fakeLink(false);
    const outcome = await new ConnectFeaturedConnector(new FakeToolsApi(), link).execute(slack);
    expect(outcome).toMatchObject({ ok: true, linkRequested: false, tool: { id: "slack" } });
  });
});
