import { describe, expect, it } from "vitest";
import { ClaudeLoginError } from "../../application/ports/claude-login";
import { buildLoginCommands, TerminalClaudeLogin } from "./terminal-claude-login";

describe("buildLoginCommands (#216)", () => {
  it("Windows : le binaire est lancé directement, détaché, avec /login", () => {
    expect(buildLoginCommands("win32", "C:\\sdk\\claude.exe")).toEqual([
      { command: "C:\\sdk\\claude.exe", args: ["/login"] },
    ]);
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
  const runs: Array<{ command: string; args: string[] }> = [];
  const login = new TerminalClaudeLogin({
    platform,
    resolveBinary: () => binary,
    run: (command, args) => {
      runs.push({ command, args });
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

  it("Windows : lance le binaire avec /login", async () => {
    const { login, runs } = setup("win32", "C:\\sdk\\claude.exe", () => true);
    await login.start();
    expect(runs).toEqual([{ command: "C:\\sdk\\claude.exe", args: ["/login"] }]);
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
