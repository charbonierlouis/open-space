import { describe, expect, it } from "vitest";
import { createTool } from "../tool";
import { toolFixture } from "../../../../testing/organisation-fixtures";
import {
  FEATURED_CONNECTORS,
  featuredConnectorDraft,
  featuredConnectorId,
  isFeaturedTool,
} from "./featured-connectors";

describe("FEATURED_CONNECTORS : connecteurs proposés", () => {
  it("propose Slack, Jira, GitHub et GitLab, dans cet ordre", () => {
    expect(FEATURED_CONNECTORS.map((connector) => connector.name)).toEqual([
      "Slack",
      "Jira",
      "GitHub",
      "GitLab",
    ]);
  });

  it("chaque entrée a une adresse en https", () => {
    for (const connector of FEATURED_CONNECTORS) {
      expect(connector.url, connector.name).toMatch(/^https:\/\//);
    }
  });

  it("chaque entrée est acceptée par createTool (https, aucun secret)", () => {
    for (const connector of FEATURED_CONNECTORS) {
      const created = createTool(featuredConnectorDraft(connector));
      expect(created.ok, connector.name).toBe(true);
      expect(created.ok && created.value).toMatchObject({
        id: featuredConnectorId(connector),
        kind: "connector",
        name: connector.name,
        transport: "http",
        url: connector.url,
      });
    }
  });

  it("les identifiants sont uniques", () => {
    const ids = FEATURED_CONNECTORS.map(featuredConnectorId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("chaque entrée a une phrase de description", () => {
    for (const connector of FEATURED_CONNECTORS) {
      expect(connector.description?.trim(), connector.name).toBeTruthy();
    }
  });
});

describe("featuredConnectorDraft : une entrée sans adresse valide est refusée", () => {
  it("une adresse vide ou en http n'est pas acceptée par createTool", () => {
    for (const url of ["", "http://exemple.test/mcp", "pas une adresse"]) {
      const created = createTool(featuredConnectorDraft({ name: "Test", url }));
      expect(created.ok, url).toBe(false);
    }
  });
});

describe("isFeaturedTool : le même connecteur, pas seulement le même nom", () => {
  const slack = FEATURED_CONNECTORS[0]!;
  const same = toolFixture({ id: "slack", name: "Slack", transport: "http", url: slack.url });

  it("un connecteur distant à la même adresse est le connecteur proposé", () => {
    expect(isFeaturedTool(same, slack)).toBe(true);
  });

  it("même identifiant mais autre adresse, autre transport ou autre type : non", () => {
    expect(isFeaturedTool({ ...same, url: "https://autre.example.com/mcp" }, slack)).toBe(false);
    expect(isFeaturedTool({ ...same, transport: "sse" }, slack)).toBe(false);
    expect(isFeaturedTool({ ...same, kind: "plugin", path: "plugins/slack" }, slack)).toBe(false);
  });
});
