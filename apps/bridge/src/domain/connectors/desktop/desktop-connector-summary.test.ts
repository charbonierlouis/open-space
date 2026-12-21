import { TOOL_CONTROL_CHARACTERS } from "@open-space/shared/domain";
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

  it("neutralise le nom d'origine et le programme (contrôle, bidi, longueur)", () => {
    const d: DesktopDeclaration = {
      ...youtube,
      name: "a\u001b[31mb\u202Ec" + "x".repeat(200),
      command: "C:\\bin\\p\u0007\u2066q.exe",
    };
    const s = summarizeDesktopConnector(d, assessDesktopConnector(d, []));
    expect(TOOL_CONTROL_CHARACTERS.test(s.originalName)).toBe(false);
    expect(s.originalName).not.toMatch(/[\u202a-\u202e\u2066-\u2069]/);
    expect(s.originalName.length).toBeLessThanOrEqual(80);
    expect(s.program).toBe("pq.exe");
  });

  it("refus : motif rendu, importabilité fausse", () => {
    const s = summarizeDesktopConnector(youtube, assessDesktopConnector(youtube, ["youtube"]));
    expect(s.importable).toBe(false);
    expect(s.reason).toBe("already_in_claude_code");
    expect(s.proposedName).toBe("youtube");
    const bad = { ...youtube, name: "!!!" };
    expect(summarizeDesktopConnector(bad, assessDesktopConnector(bad, [])).proposedName).toBeNull();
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

describe("summarizeDesktopConnector : plafond du nombre de secrets", () => {
  it("secretCount est plafonné à 99", () => {
    const env = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`V${i}`, "x"]));
    const d: DesktopDeclaration = {
      name: "a",
      transport: "stdio",
      command: "C:\\bin\\a.exe",
      args: [],
      env,
      url: undefined,
      headers: {},
    };
    expect(summarizeDesktopConnector(d, assessDesktopConnector(d, [])).secretCount).toBe(99);
  });
});
