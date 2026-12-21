import { describe, expect, it } from "vitest";
import { assessDesktopConnector, windowsScriptLaunchOf } from "./assess-desktop-connector";
import type { DesktopDeclaration } from "./parse-desktop-config";

const stdio = (over: Partial<DesktopDeclaration> = {}): DesktopDeclaration => ({
  name: "youtube",
  transport: "stdio",
  command: "C:\\bin\\youtube-mcp.exe",
  args: [],
  env: { A: "1", B: "2" },
  url: undefined,
  headers: {},
  ...over,
});
const remote = (url: unknown): DesktopDeclaration =>
  stdio({ transport: "http", command: undefined, url, env: {} });
const refusal = (d: DesktopDeclaration, existing: string[] = []) => {
  const a = assessDesktopConnector(d, existing);
  return a.importable ? "importable" : a.reason;
};

describe("assessDesktopConnector", () => {
  it("stdio avec chemin absolu : importable, nom proposé et lancement", () => {
    expect(assessDesktopConnector(stdio({ args: ["-v"] }), [])).toEqual({
      importable: true,
      proposedName: "youtube",
      transport: "stdio",
      launch: { kind: "absolute", command: "C:\\bin\\youtube-mcp.exe", args: ["-v"] },
    });
  });

  it("nom nu : à résoudre plus tard ; chemin relatif : refusé", () => {
    const bare = assessDesktopConnector(stdio({ command: "npx", args: ["-y", "x"] }), []);
    expect(bare.importable && bare.launch?.kind).toBe("bare");
    expect(refusal(stdio({ command: "./bin/x" }))).toBe("invalid_command");
  });

  it("nom déjà dans Claude Code (nom normalisé, toutes portées)", () => {
    expect(refusal(stdio(), ["youtube"])).toBe("already_in_claude_code");
    expect(refusal(stdio({ name: "YouTube Uploader" }), ["youtube-uploader"])).toBe(
      "already_in_claude_code",
    );
    expect(refusal(stdio({ name: "my.server" }), ["my_server"])).toBe("already_in_claude_code");
  });

  it("comparaison avec les noms existants insensible à la casse", () => {
    expect(refusal(stdio(), ["YouTube"])).toBe("already_in_claude_code");
  });

  it("chemins UNC, \\\\?\\ et relatifs au lecteur : invalid_command", () => {
    for (const command of ["\\\\srv\\x\\a.exe", "\\\\?\\C:\\a.exe", "//srv/x/a", "C:foo.exe"]) {
      expect(refusal(stdio({ command }))).toBe("invalid_command");
    }
  });

  it("refus : le nom proposé est rendu, `null` si invalid_name", () => {
    const a = assessDesktopConnector(stdio(), ["youtube"]);
    expect(!a.importable && a.proposedName).toBe("youtube");
    const b = assessDesktopConnector(stdio({ name: "!!!" }), []);
    expect(!b.importable && b.proposedName).toBeNull();
  });

  it("http sans url textuelle : invalid_url", () => {
    expect(refusal(stdio({ transport: "http", url: 3 }))).toBe("invalid_url");
  });

  it("transport inconnu : unsupported_transport", () => {
    expect(refusal(stdio({ transport: "unsupported" }))).toBe("unsupported_transport");
  });

  it("nom vide après normalisation ou réservé : invalid_name", () => {
    expect(refusal(stdio({ name: "!!!" }))).toBe("invalid_name");
    expect(refusal(stdio({ name: "open_space_browser" }))).toBe("invalid_name");
    expect(refusal(stdio({ name: "Open Space" }))).toBe("invalid_name");
    expect(refusal(stdio({ name: "open-space-tools" }))).toBe("invalid_name");
    expect(refusal(stdio({ name: "open-spaces" }))).toBe("importable");
  });

  it.each([
    ["vide", ""],
    ["blanche", "   "],
    ["contrôle", "a\nb"],
    ["non chaîne", 3],
    ["absente", undefined],
  ])("commande %s : invalid_command", (_l, command) => {
    expect(refusal(stdio({ command }))).toBe("invalid_command");
  });

  it("argument non chaîne ou avec caractère de contrôle : invalid_command", () => {
    expect(refusal(stdio({ args: ["a", 3] }))).toBe("invalid_command");
    expect(refusal(stdio({ args: ["a\u0000"] }))).toBe("invalid_command");
    expect(refusal(stdio({ args: "x" }))).toBe("invalid_command");
  });

  it(".cmd / .bat : forme `cmd /c`, refus si métacaractère dans un argument", () => {
    const ok = assessDesktopConnector(stdio({ command: "C:\\t\\run.CMD", args: ["a", "b"] }), []);
    expect(ok.importable && ok.launch).toEqual({
      kind: "bare",
      command: "cmd",
      args: ["/c", "C:\\t\\run.CMD", "a", "b"],
      script: { kind: "absolute", command: "C:\\t\\run.CMD" },
    });
    const bare = assessDesktopConnector(stdio({ command: "run.bat", args: [] }), []);
    expect(bare.importable && bare.launch?.script).toEqual({ kind: "bare", command: "run.bat" });
    for (const bad of ["a&b", "a|b", "a<b", "a>b", "a^b", "%PATH%", 'a"b']) {
      expect(refusal(stdio({ command: "C:\\t\\run.bat", args: [bad] }))).toBe("invalid_command");
    }
  });

  it("distant : url nettoyée ; http hors hôte local ou illisible : invalid_url", () => {
    const ok = assessDesktopConnector(remote("https://x.test/mcp?token=abc#f"), []);
    expect(ok.importable && ok.url).toBe("https://x.test/mcp");
    expect(refusal(remote("http://x.test/mcp"))).toBe("invalid_url");
    expect(refusal(remote("nope"))).toBe("invalid_url");
    expect(refusal(remote(3))).toBe("invalid_url");
    expect(refusal(remote("http://localhost:3000/mcp"))).toBe("importable");
  });
});

describe("windowsScriptLaunchOf", () => {
  it("cmd /c sur le programme résolu, cible conservée", () => {
    expect(windowsScriptLaunchOf("C:\\npm\\npx.cmd", ["-y", "x"])).toEqual({
      kind: "bare",
      command: "cmd",
      args: ["/c", "C:\\npm\\npx.cmd", "-y", "x"],
      script: { kind: "absolute", command: "C:\\npm\\npx.cmd" },
    });
  });

  it("refuse un métacaractère dans un argument ou dans le programme", () => {
    expect(windowsScriptLaunchOf("C:\\a.cmd", ["a&b"])).toBeUndefined();
    expect(windowsScriptLaunchOf("C:\\a%b.cmd", [])).toBeUndefined();
  });
});
