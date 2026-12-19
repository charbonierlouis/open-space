import { describe, expect, it } from "vitest";
import { ClaudeLoginError } from "../../application/ports/claude-login";
import { buildLoginCommands, TerminalClaudeLogin } from "./terminal-claude-login";

describe("buildLoginCommands (#216)", () => {
  it("Windows : PowerShell ouvre une vraie console ; le chemin passe par l'environnement", () => {
    expect(buildLoginCommands("win32", "C:\\sdk\\claude.exe")).toEqual([
      {
        command: "powershell.exe",
        args: [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "Start-Process -FilePath $env:OPEN_SPACE_CLAUDE_BINARY -ArgumentList '/login'",
        ],
        env: { OPEN_SPACE_CLAUDE_BINARY: "C:\\sdk\\claude.exe" },
      },
    ]);
  });

  it("Windows : le chemin n'entre jamais dans la ligne de commande interprétée", () => {
    const hostile = "C:\\a b\\%PATH%\\$(calc)';&.exe";
    const [command] = buildLoginCommands("win32", hostile);
    expect(command!.args.join(" ")).not.toContain("calc");
    expect(command!.args.join(" ")).not.toContain("%PATH%");
    expect(command!.env).toEqual({ OPEN_SPACE_CLAUDE_BINARY: hostile });
  });

  it("macOS : osascript ouvre Terminal avec le binaire protégé par des guillemets simples", () => {
    const [command, ...others] = buildLoginCommands("darwin", "/Users/o'neil/claude");
    expect(others).toEqual([]);
    expect(command!.command).toBe("osascript");
    expect(command!.args).toEqual([
      "-e",
      `tell application "Terminal" to do script "'/Users/o'\\\\''neil/claude' /login"`,
      "-e",
      'tell application "Terminal" to activate',
    ]);
  });

  it("Linux : émulateurs essayés dans l'ordre, le binaire comme argument séparé", () => {
    const commands = buildLoginCommands("linux", "/opt/claude");
    expect(commands.map((c) => c.command)).toEqual([
      "x-terminal-emulator",
      "gnome-terminal",
      "konsole",
      "xfce4-terminal",
      "xterm",
    ]);
    expect(commands[1]!.args).toEqual(["--", "/opt/claude", "/login"]);
    expect(commands[0]!.args).toEqual(["-e", "/opt/claude", "/login"]);
  });
});

function setup(platform: string, binary: string | null, accept: (command: string) => boolean) {
  const runs: Array<{ command: string; args: string[]; env?: Record<string, string> }> = [];
  const login = new TerminalClaudeLogin({
    platform,
    resolveBinary: () => binary,
    run: (command, args, env) => {
      runs.push({ command, args, ...(env ? { env } : {}) });
      return Promise.resolve(accept(command));
    },
  });
  return { login, runs };
}

describe("TerminalClaudeLogin (#216)", () => {
  it("binaire introuvable : ClaudeLoginError binary_not_found, rien n'est lancé", async () => {
    const { login, runs } = setup("win32", null, () => true);
    await expect(login.start()).rejects.toMatchObject({
      name: "ClaudeLoginError",
      reason: "binary_not_found",
    });
    await expect(login.start()).rejects.toBeInstanceOf(ClaudeLoginError);
    expect(runs).toEqual([]);
  });

  it("Windows : lance PowerShell avec le chemin du binaire en variable d'environnement", async () => {
    const { login, runs } = setup("win32", "C:\\sdk\\claude.exe", () => true);
    await login.start();
    expect(runs).toHaveLength(1);
    expect(runs[0]!.command).toBe("powershell.exe");
    expect(runs[0]!.env).toEqual({ OPEN_SPACE_CLAUDE_BINARY: "C:\\sdk\\claude.exe" });
    expect(runs[0]!.args.join(" ")).not.toContain("claude.exe");
  });

  it("macOS : lance osascript", async () => {
    const { login, runs } = setup("darwin", "/sdk/claude", () => true);
    await login.start();
    expect(runs.map((r) => r.command)).toEqual(["osascript"]);
  });

  it("Linux : s'arrête au premier émulateur qui démarre", async () => {
    const { login, runs } = setup("linux", "/sdk/claude", (c) => c === "konsole");
    await login.start();
    expect(runs.map((r) => r.command)).toEqual([
      "x-terminal-emulator",
      "gnome-terminal",
      "konsole",
    ]);
  });

  it("aucun terminal ne démarre : ClaudeLoginError no_terminal", async () => {
    const { login, runs } = setup("linux", "/sdk/claude", () => false);
    await expect(login.start()).rejects.toMatchObject({ reason: "no_terminal" });
    expect(runs).toHaveLength(5);
  });

  it("l'erreur ne contient ni chemin ni commande", async () => {
    const { login } = setup("linux", "/secret/claude", () => false);
    const error = await login.start().then(
      () => new Error("aucune erreur"),
      (e: unknown) => e as Error,
    );
    expect(error.message).not.toContain("/secret");
  });
});
