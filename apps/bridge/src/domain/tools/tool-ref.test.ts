import { describe, expect, it } from "vitest";
import { validateToolRef, type ToolRef } from "./tool-ref";

const stdio = (command: string, over: Partial<ToolRef> = {}): ToolRef =>
  ({
    kind: "connector",
    id: "github",
    name: "GitHub",
    transport: "stdio",
    command,
    ...over,
  }) as ToolRef;
const remote = (url: string, transport: "http" | "sse" = "http"): ToolRef => ({
  kind: "connector",
  id: "slack",
  name: "Slack",
  transport,
  url,
});
const plugin = (path: string): ToolRef => ({ kind: "plugin", id: "mon-plugin", name: "P", path });

function refused(ref: ToolRef): string {
  const result = validateToolRef(ref);
  if (result.ok) throw new Error("référence acceptée à tort");
  return result.message;
}

describe("validateToolRef — commande locale (stdio)", () => {
  it("découpe la commande en programme nu et arguments", () => {
    expect(validateToolRef(stdio("  npx   -y @acme/mcp@1.2.3 --port 80 "))).toEqual({
      ok: true,
      tool: {
        kind: "stdio",
        id: "github",
        name: "GitHub",
        program: "npx",
        args: ["-y", "@acme/mcp@1.2.3", "--port", "80"],
      },
    });
  });

  it("accepte une commande sans argument", () => {
    const result = validateToolRef(stdio("uvx"));
    expect(result).toMatchObject({ ok: true, tool: { program: "uvx", args: [] } });
  });

  it.each([
    "npx a; rm -rf /",
    "npx a | cat",
    "npx a && b",
    "npx $HOME",
    "npx `id`",
    "npx a > f",
    "npx a\nb",
  ])("refuse le métacaractère de shell : %j", (command) => {
    expect(refused(stdio(command))).toMatch(/shell/i);
  });

  it.each([`node "a b"`, "node 'a b'", "node a\\ b"])("refuse les guillemets : %j", (command) => {
    expect(refused(stdio(command))).toMatch(/guillemet/i);
  });

  it.each(["./serveur", "/usr/bin/node", "../x", "-x", "~/bin/x", ""])(
    "refuse un programme qui n'est pas un nom nu : %j",
    (command) => {
      expect(refused(stdio(command))).toMatch(/programme/i);
    },
  );

  it("refuse un secret visible, sans le répéter dans le message", () => {
    const message = refused(stdio("npx srv --token ghp_abcdefghij0123456789"));
    expect(message).toMatch(/secret/i);
    expect(message).not.toContain("ghp_");
  });

  it("refuse un caractère de contrôle et une commande trop longue", () => {
    expect(refused(stdio("node a\u0007b"))).toMatch(/contrôle/i);
    expect(refused(stdio(`node ${"a".repeat(400)}`))).toMatch(/trop longue/i);
  });
});

describe("validateToolRef — identifiant et nom", () => {
  it.each(["Slack", "a_b", "-a", "a--b", "", "x".repeat(41)])("refuse l'identifiant %j", (id) => {
    expect(refused(stdio("node", { id }))).toMatch(/identifiant/i);
  });

  it("réserve « browser » au navigateur", () => {
    expect(refused(stdio("node", { id: "browser" }))).toMatch(/réservé/i);
    expect(validateToolRef({ kind: "browser", id: "browser", name: "Nav" })).toMatchObject({
      ok: true,
      tool: { kind: "browser" },
    });
  });

  it("refuse un nom vide, trop long ou avec un caractère de contrôle ; le nom est rogné", () => {
    expect(refused(stdio("node", { name: "   " }))).toMatch(/nom/i);
    expect(refused(stdio("node", { name: "a".repeat(81) }))).toMatch(/nom/i);
    expect(refused(stdio("node", { name: "a\u001b[31mb" }))).toMatch(/nom/i);
    expect(validateToolRef(stdio("node", { name: "  Nom  " }))).toMatchObject({
      tool: { name: "Nom" },
    });
  });
});

describe("validateToolRef — serveur distant (http, sse)", () => {
  it("accepte https et http vers un hôte local, URL normalisée", () => {
    expect(validateToolRef(remote("https://mcp.exemple.com/sse", "sse"))).toEqual({
      ok: true,
      tool: {
        kind: "remote",
        id: "slack",
        name: "Slack",
        transport: "sse",
        url: "https://mcp.exemple.com/sse",
      },
    });
    for (const url of ["http://127.0.0.1:8080/mcp", "http://localhost/mcp", "http://[::1]/mcp"]) {
      expect(validateToolRef(remote(url)).ok).toBe(true);
    }
  });

  it.each([
    ["http://exemple.com/mcp", /https/i],
    ["ftp://exemple.com", /https/i],
    ["pas une url", /url/i],
    ["https://user:pass@exemple.com/", /identifiants/i],
    ["https://exemple.com/#frag", /fragment/i],
    ["https://exemple.com/?api_key=x", /paramètre/i],
    ["https://exemple.com/?Token=x", /paramètre/i],
    ["https://exemple.com/\nx", /contrôle/i],
  ])("refuse %j", (url, pattern) => {
    expect(refused(remote(url))).toMatch(pattern);
  });

  it("refuse une URL trop longue", () => {
    expect(refused(remote(`https://exemple.com/${"a".repeat(500)}`))).toMatch(/trop longue/i);
  });
});

describe("validateToolRef — plugin", () => {
  it("découpe le chemin relatif en segments", () => {
    expect(validateToolRef(plugin("acme//outils/./v1"))).toEqual({
      ok: true,
      tool: { kind: "plugin", id: "mon-plugin", name: "P", segments: ["acme", "outils", "v1"] },
    });
  });

  it.each(["/etc", "\\etc", "C:\\x", "../x", "a/../../x", "a\\..\\x", "", "  ", ".", "a\u0000b"])(
    "refuse le chemin %j",
    (path) => {
      expect(refused(plugin(path))).toMatch(/chemin/i);
    },
  );
});
