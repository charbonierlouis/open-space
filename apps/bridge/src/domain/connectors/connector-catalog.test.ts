import { MAX_CLAUDE_CONNECTORS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { buildConnectorList, connectorOf, type RawMcpServer } from "./connector-catalog";

const raw = (over: Partial<RawMcpServer> = {}): RawMcpServer => ({
  name: "figma",
  status: "connected",
  source: "user",
  transport: "http",
  url: "https://mcp.figma.com/mcp",
  ...over,
});

describe("connectorOf : un serveur du SDK devient un connecteur (D1)", () => {
  it("serveur utilisateur HTTP : retirable, adresse rendue", () => {
    expect(connectorOf(raw())).toEqual({
      name: "figma",
      status: "connected",
      scope: "user",
      removable: true,
      transport: "http",
      url: "https://mcp.figma.com/mcp",
    });
  });

  it("needs-auth devient needs_auth ; les autres états passent tels quels", () => {
    expect(connectorOf(raw({ status: "needs-auth" }))?.status).toBe("needs_auth");
    for (const status of ["connected", "failed", "pending", "disabled"]) {
      expect(connectorOf(raw({ status }))?.status).toBe(status);
    }
  });

  it("un état inconnu (CLI plus récente) est lu `pending`, jamais une panne", () => {
    expect(connectorOf(raw({ status: "paused" }))?.status).toBe("pending");
  });

  it("connecteur claude.ai : transport claudeai, non retirable, sans adresse", () => {
    expect(
      connectorOf(
        raw({
          name: "claude.ai Figma",
          source: "claudeai",
          transport: "claudeai-proxy",
          url: "https://secret.example/proxy/abc",
        }),
      ),
    ).toEqual({
      name: "claude.ai Figma",
      status: "connected",
      scope: "claudeai",
      removable: false,
      transport: "claudeai",
    });
  });

  it("managed et enterprise : portée managed, lecture seule", () => {
    for (const source of ["managed", "enterprise"]) {
      expect(connectorOf(raw({ source }))).toMatchObject({ scope: "managed", removable: false });
    }
  });

  it("stdio : seulement le NOM du programme, jamais le chemin ni les arguments", () => {
    const stdio = raw({
      transport: "stdio",
      url: undefined,
      command: "C:\\Users\\bob\\AppData\\npm\\npx.cmd",
    });
    expect(connectorOf(stdio)).toMatchObject({ transport: "stdio", program: "npx.cmd" });
    expect(connectorOf({ ...stdio, command: "/usr/local/bin/uvx" })).toMatchObject({
      program: "uvx",
    });
    expect(connectorOf({ ...stdio, command: "npx -y @acme/serveur" })).toMatchObject({
      program: "npx",
    });
  });

  it("stdio sans type explicite (valeur par défaut du SDK) : transport stdio", () => {
    expect(
      connectorOf(raw({ transport: undefined, url: undefined, command: "node" })),
    ).toMatchObject({ transport: "stdio", program: "node" });
  });

  it("stdio : programme neutralisé, coupé et omis s'il est illisible", () => {
    const stdio = raw({ transport: "stdio", url: undefined });
    expect(connectorOf({ ...stdio, command: "a\u202eb" })?.transport).toBe("stdio");
    expect(connectorOf({ ...stdio, command: "a\u202eb" })).toMatchObject({
      program: "a[U+202E]b",
    });
    const long = connectorOf({ ...stdio, command: "x".repeat(500) });
    expect(long && "program" in long ? long.program : "").toHaveLength(100);
    expect(connectorOf({ ...stdio, command: "   " })).not.toHaveProperty("program");
    expect(connectorOf({ ...stdio, command: undefined })).not.toHaveProperty("program");
  });

  it("l'adresse est nettoyée : identifiants, fragment et paramètres secrets retirés", () => {
    expect(
      connectorOf(raw({ url: "https://u:p@mcp.example.com/mcp?api_key=zzz&x=1#frag" })),
    ).toMatchObject({ url: "https://mcp.example.com/mcp?x=1" });
  });

  it("une adresse inexploitable est omise, le connecteur reste listé", () => {
    const connector = connectorOf(raw({ url: "ftp://exemple" }));
    expect(connector).toMatchObject({ name: "figma", transport: "http" });
    expect(connector).not.toHaveProperty("url");
    expect(connectorOf(raw({ url: undefined }))).not.toHaveProperty("url");
  });

  it("jamais listés : project, local, dynamic, agent, sdk, plugin, inconnu, absent", () => {
    for (const source of [
      "project",
      "local",
      "dynamic",
      "agent",
      "sdk",
      "plugin",
      "x",
      undefined,
    ]) {
      expect(connectorOf(raw({ source }))).toBeUndefined();
    }
  });

  it("la portée vient de `source` : un nom qui ressemble à claude.ai ne change rien", () => {
    expect(connectorOf(raw({ name: "claude.ai Pirate", source: "user" }))).toMatchObject({
      scope: "user",
      transport: "http",
    });
  });

  it("transport hors stdio, http, sse (ws, sdk, inconnu) : non listé", () => {
    for (const transport of ["ws", "sdk", "inconnu"]) {
      expect(connectorOf(raw({ transport }))).toBeUndefined();
    }
  });

  it("nom invalide ou trop long : non listé", () => {
    for (const name of ["", " figma", "figma ", "a\nb", "a\u202eb", "x".repeat(101)]) {
      expect(connectorOf(raw({ name }))).toBeUndefined();
    }
  });

  it("nom réservé aux serveurs internes (après normalisation) : non listé", () => {
    for (const name of ["open_space", "open_space_browser", "open space organisation"]) {
      expect(connectorOf(raw({ name }))).toBeUndefined();
    }
  });
});

describe("buildConnectorList", () => {
  it("trie par portée (user, claudeai, managed) puis par nom", () => {
    const { connectors, truncated } = buildConnectorList([
      raw({ name: "zeta", source: "managed" }),
      raw({ name: "claude.ai B", source: "claudeai", transport: "claudeai-proxy" }),
      raw({ name: "beta" }),
      raw({ name: "alpha" }),
      raw({ name: "claude.ai A", source: "claudeai", transport: "claudeai-proxy" }),
    ]);
    expect(connectors.map((c) => c.name)).toEqual([
      "alpha",
      "beta",
      "claude.ai A",
      "claude.ai B",
      "zeta",
    ]);
    expect(truncated).toBe(false);
  });

  it("ignore les serveurs exclus et garde la première occurrence d'un nom en double", () => {
    const { connectors } = buildConnectorList([
      raw({ name: "a", url: "https://un.example.com/" }),
      raw({ name: "p", source: "project" }),
      raw({ name: "a", url: "https://deux.example.com/" }),
    ]);
    expect(connectors).toHaveLength(1);
    expect(connectors[0]).toMatchObject({ name: "a", url: "https://un.example.com/" });
  });

  it("coupe à MAX_CLAUDE_CONNECTORS et le dit", () => {
    const many = Array.from({ length: MAX_CLAUDE_CONNECTORS + 5 }, (_, i) =>
      raw({ name: `srv-${String(i).padStart(3, "0")}` }),
    );
    const { connectors, truncated } = buildConnectorList(many);
    expect(connectors).toHaveLength(MAX_CLAUDE_CONNECTORS);
    expect(truncated).toBe(true);
  });

  it("liste vide : rien, non tronquée", () => {
    expect(buildConnectorList([])).toEqual({ connectors: [], truncated: false });
  });
});
