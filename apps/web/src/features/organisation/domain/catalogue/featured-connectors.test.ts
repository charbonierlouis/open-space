import { describe, expect, it } from "vitest";
import { createClaudeConnectorDraft } from "../claude-connector-draft";
import {
  FEATURED_CONNECTORS,
  featuredConnectorDraft,
  featuredConnectorName,
} from "./featured-connectors";

// Connecteurs courants (#193) : depuis #290, ils ne s'ajoutent plus en un clic mais PRÉREMPLISSENT le
// formulaire « Ajouter un connecteur » (l'ajout passe par Claude Code, après accord sur l'ordinateur).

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

  it("chaque entrée donne un brouillon accepté par le domaine (nom du serveur, https, aucun secret)", () => {
    for (const connector of FEATURED_CONNECTORS) {
      const created = createClaudeConnectorDraft(featuredConnectorDraft(connector));
      expect(created.ok, connector.name).toBe(true);
      expect(created.ok && created.value).toEqual({
        name: featuredConnectorName(connector),
        transport: "http",
        url: connector.url,
      });
    }
  });

  it("le nom du serveur est le slug du nom affiché", () => {
    expect(featuredConnectorName({ name: "GitHub" })).toBe("github");
    expect(FEATURED_CONNECTORS.map(featuredConnectorName)).toEqual([
      "slack",
      "jira",
      "github",
      "gitlab",
    ]);
  });

  it("les noms de serveur sont uniques", () => {
    const names = FEATURED_CONNECTORS.map(featuredConnectorName);
    expect(new Set(names).size).toBe(names.length);
  });

  it("chaque entrée a une phrase de description", () => {
    for (const connector of FEATURED_CONNECTORS) {
      expect(connector.description?.trim(), connector.name).toBeTruthy();
    }
  });
});

describe("featuredConnectorDraft : une entrée sans adresse valide est refusée", () => {
  it("une adresse vide ou en http n'est pas acceptée par le domaine", () => {
    for (const url of ["", "http://exemple.test/mcp", "pas une adresse"]) {
      const created = createClaudeConnectorDraft(featuredConnectorDraft({ name: "Test", url }));
      expect(created.ok, url).toBe(false);
    }
  });
});
