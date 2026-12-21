import { describe, expect, it } from "vitest";
import { assessDesktopConnector } from "./assess-desktop-connector";
import { desktopConnectorFingerprint } from "./desktop-connector-fingerprint";
import { summarizeDesktopConnector } from "./desktop-connector-summary";
import type { DesktopDeclaration } from "./parse-desktop-config";

const youtube: DesktopDeclaration = {
  name: "YouTube",
  transport: "stdio",
  command: "C:\\Program Files\\yt\\youtube-mcp.exe",
  args: ["--key", "SECRET-ARG"],
  env: { YT_KEY: "valeur-secrete", YT_ID: "other-secret" },
  url: undefined,
  headers: {},
};

describe("summarizeDesktopConnector", () => {
  it("vue sans secret : nom du programme, secretCount, aucune valeur", () => {
    const summary = summarizeDesktopConnector(youtube, assessDesktopConnector(youtube, []));
    expect(summary).toEqual({
      originalName: "YouTube",
      proposedName: "youtube",
      transport: "stdio",
      program: "youtube-mcp.exe",
      address: null,
      secretCount: 2,
      importable: true,
      reason: null,
    });
    const text = JSON.stringify(summary);
    expect(text).not.toContain("valeur-secrete");
    expect(text).not.toContain("SECRET-ARG");
    expect(text).not.toContain("Program Files");
  });

  it("distant : adresse nettoyée, headers comptés", () => {
    const d: DesktopDeclaration = {
      name: "r",
      transport: "http",
      command: undefined,
      args: [],
      env: {},
      url: "https://x.test/mcp?token=abc",
      headers: { Authorization: "Bearer z" },
    };
    const s = summarizeDesktopConnector(d, assessDesktopConnector(d, []));
    expect(s.address).toBe("https://x.test/mcp");
    expect(s.program).toBeNull();
    expect(s.secretCount).toBe(1);
  });

  it("refus : motif rendu, importabilité fausse", () => {
    const s = summarizeDesktopConnector(youtube, assessDesktopConnector(youtube, ["youtube"]));
    expect(s.importable).toBe(false);
    expect(s.reason).toBe("already_in_claude_code");
  });
});

describe("desktopConnectorFingerprint", () => {
  const hasher = { sha256Hex: (t: string) => `h(${t})` };

  it("couvre la configuration complète, secrets compris", () => {
    const a = desktopConnectorFingerprint(youtube, hasher);
    const b = desktopConnectorFingerprint(
      { ...youtube, env: { ...youtube.env, YT_KEY: "autre" } },
      hasher,
    );
    expect(a).not.toBe(b);
  });

  it("ne dépend pas de l'ordre des clés", () => {
    const reordered = { ...youtube, env: { YT_ID: "other-secret", YT_KEY: "valeur-secrete" } };
    expect(desktopConnectorFingerprint(reordered, hasher)).toBe(
      desktopConnectorFingerprint(youtube, hasher),
    );
  });
});
