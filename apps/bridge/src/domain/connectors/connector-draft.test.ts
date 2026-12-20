import { MAX_TOOL_ID_LENGTH, MAX_TOOL_URL_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { serverConfigurationOf, validateConnectorDraft } from "./connector-draft";

describe("validateConnectorDraft : brouillon NON fiable venu du site", () => {
  it("commande locale : programme nu et arguments découpés", () => {
    expect(
      validateConnectorDraft({
        name: "github",
        transport: "stdio",
        command: "npx -y @acme/github-mcp@1.0.0",
      }),
    ).toEqual({
      ok: true,
      draft: {
        name: "github",
        transport: "stdio",
        program: "npx",
        args: ["-y", "@acme/github-mcp@1.0.0"],
      },
    });
  });

  it("serveur distant : adresse normalisée", () => {
    expect(
      validateConnectorDraft({
        name: "figma",
        transport: "http",
        url: "https://mcp.figma.com/mcp",
      }),
    ).toEqual({
      ok: true,
      draft: { name: "figma", transport: "http", url: "https://mcp.figma.com/mcp" },
    });
  });

  it("refuse un nom hors TOOL_ID_PATTERN, trop long, ou qui commence par un tiret", () => {
    for (const name of [
      "",
      "Figma",
      "a b",
      "-x",
      "a".repeat(MAX_TOOL_ID_LENGTH + 1),
      "open_space",
    ]) {
      const result = validateConnectorDraft({ name, transport: "http", url: "https://a.example/" });
      expect(result.ok).toBe(false);
    }
  });

  it("refuse les règles partagées : métacaractère, secret visible, guillemets", () => {
    for (const command of ["npx a; rm -rf /", "npx --token=sk-ant-abcdefghijklmnop", 'npx "a b"']) {
      expect(validateConnectorDraft({ name: "x", transport: "stdio", command }).ok).toBe(false);
    }
  });

  it("refuse une adresse http hors machine locale, avec identifiants, fragment ou secret", () => {
    for (const url of [
      "http://exemple.com/mcp",
      "https://u:p@exemple.com/",
      "https://exemple.com/#x",
      "https://exemple.com/?api_key=abc",
      "https://exemple.com/" + "a".repeat(MAX_TOOL_URL_LENGTH),
      "pas une url",
    ]) {
      expect(validateConnectorDraft({ name: "x", transport: "sse", url }).ok).toBe(false);
    }
  });

  it("le message de refus ne reprend jamais la valeur refusée", () => {
    const result = validateConnectorDraft({
      name: "x",
      transport: "stdio",
      command: "npx --token=sk-ant-abcdefghijklmnop",
    });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain("sk-ant");
  });
});

describe("serverConfigurationOf : JSON passé à `claude mcp add-json` (entrée standard)", () => {
  const stdio = {
    name: "github",
    transport: "stdio" as const,
    program: "npx",
    args: ["-y", "pkg"],
  };
  const remote = { name: "figma", transport: "http" as const, url: "https://a.example/mcp" };

  it("stdio sans secret : type, commande, arguments", () => {
    expect(serverConfigurationOf(stdio, undefined)).toEqual({
      type: "stdio",
      command: "npx",
      args: ["-y", "pkg"],
    });
  });

  it("stdio avec variables saisies : env ajouté", () => {
    expect(serverConfigurationOf(stdio, { kind: "env", env: { TOKEN: "s3cret" } })).toEqual({
      type: "stdio",
      command: "npx",
      args: ["-y", "pkg"],
      env: { TOKEN: "s3cret" },
    });
  });

  it("distant avec en-têtes saisis : headers ajouté", () => {
    expect(
      serverConfigurationOf(remote, { kind: "headers", headers: { Authorization: "Bearer x" } }),
    ).toEqual({
      type: "http",
      url: "https://a.example/mcp",
      headers: { Authorization: "Bearer x" },
    });
  });

  it("un identifiant d'une autre forme que le transport est ignoré", () => {
    expect(serverConfigurationOf(remote, { kind: "env", env: { A: "b" } })).toEqual({
      type: "http",
      url: "https://a.example/mcp",
    });
    expect(serverConfigurationOf(stdio, { kind: "headers", headers: { A: "b" } })).toEqual({
      type: "stdio",
      command: "npx",
      args: ["-y", "pkg"],
    });
  });
});
