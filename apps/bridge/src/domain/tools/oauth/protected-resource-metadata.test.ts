import { describe, expect, it } from "vitest";
import {
  chooseAuthorizationServer,
  parseProtectedResourceMetadata,
  wellKnownResourceMetadataUrl,
} from "./protected-resource-metadata";

const CONNECTOR = "https://mcp.example/mcp";

describe("parseProtectedResourceMetadata (RFC 9728)", () => {
  it("lit la ressource, les serveurs d'autorisation et les portées", () => {
    expect(
      parseProtectedResourceMetadata(
        {
          resource: CONNECTOR,
          authorization_servers: ["https://auth.example"],
          scopes_supported: ["read", "write"],
        },
        CONNECTOR,
      ),
    ).toEqual({
      ok: true,
      value: {
        resource: CONNECTOR,
        authorizationServers: ["https://auth.example"],
        scopes: ["read", "write"],
      },
    });
  });

  it("refuse un resource différent de l'URL du connecteur", () => {
    expect(
      parseProtectedResourceMetadata(
        { resource: "https://autre.example/mcp", authorization_servers: ["https://a.example"] },
        CONNECTOR,
      ),
    ).toEqual({ ok: false, reason: "resource_mismatch" });
  });

  it("resource absent ou non textuel : refusé", () => {
    expect(
      parseProtectedResourceMetadata({ authorization_servers: ["https://a.example"] }, CONNECTOR),
    ).toEqual({ ok: false, reason: "resource_mismatch" });
    expect(
      parseProtectedResourceMetadata(
        { resource: 3, authorization_servers: ["https://a.example"] },
        CONNECTOR,
      ),
    ).toEqual({ ok: false, reason: "resource_mismatch" });
  });

  it.each([null, "x", 3, [], undefined])("document non objet %j : refusé", (raw) => {
    expect(parseProtectedResourceMetadata(raw, CONNECTOR)).toEqual({
      ok: false,
      reason: "invalid_document",
    });
  });

  it.each([undefined, [], "https://a.example", [3], [""]])(
    "authorization_servers %j : aucun serveur d'autorisation",
    (servers) => {
      expect(
        parseProtectedResourceMetadata(
          { resource: CONNECTOR, authorization_servers: servers },
          CONNECTOR,
        ),
      ).toEqual({ ok: false, reason: "no_authorization_server" });
    },
  );

  it("ignore les portées mal formées", () => {
    const result = parseProtectedResourceMetadata(
      { resource: CONNECTOR, authorization_servers: ["https://a.example"], scopes_supported: "x" },
      CONNECTOR,
    );
    expect(result.ok && result.value.scopes).toBeUndefined();
  });
});

describe("chooseAuthorizationServer", () => {
  it("retient le premier serveur acceptable (https)", () => {
    expect(
      chooseAuthorizationServer(
        ["http://auth.example", "pas une url", "https://b.example", "https://c.example"],
        CONNECTOR,
      ),
    ).toBe("https://b.example");
  });

  it("aucun acceptable : undefined", () => {
    expect(chooseAuthorizationServer(["http://auth.example"], CONNECTOR)).toBeUndefined();
  });

  it("connecteur local : un serveur http loopback est accepté", () => {
    expect(chooseAuthorizationServer(["http://127.0.0.1:9100"], "http://127.0.0.1:9000/mcp")).toBe(
      "http://127.0.0.1:9100",
    );
  });
});

describe("wellKnownResourceMetadataUrl (repli sans resource_metadata)", () => {
  it("insère le chemin bien connu avant le chemin du connecteur", () => {
    expect(wellKnownResourceMetadataUrl("https://mcp.example/mcp")).toBe(
      "https://mcp.example/.well-known/oauth-protected-resource/mcp",
    );
  });

  it("chemin vide : bien connu à la racine", () => {
    expect(wellKnownResourceMetadataUrl("https://mcp.example")).toBe(
      "https://mcp.example/.well-known/oauth-protected-resource",
    );
  });

  it("ignore la requête et le fragment du connecteur", () => {
    expect(wellKnownResourceMetadataUrl("https://mcp.example/a/b?x=1")).toBe(
      "https://mcp.example/.well-known/oauth-protected-resource/a/b",
    );
  });
});
