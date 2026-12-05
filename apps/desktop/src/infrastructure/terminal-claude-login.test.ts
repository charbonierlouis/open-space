import { describe, expect, it } from "vitest";
import { buildLoginCommands, TerminalClaudeLogin } from "./terminal-claude-login";

describe("buildLoginCommands : terminal système exécutant « claude /login »", () => {
  it("macOS : Terminal.app via osascript, chemin protégé", () => {
    const [first] = buildLoginCommands("darwin", '/Applications/Open "Space"/claude');
    expect(first?.command).toBe("osascript");
    const script = first?.args.join(" ") ?? "";
    expect(script).toContain('tell application "Terminal"');
    expect(script).toContain(
      'do script "\\"/Applications/Open \\\\\\"Space\\\\\\"/claude\\" /login"',
    );
  });

  it("Windows : nouvelle fenêtre de console via cmd start", () => {
    expect(buildLoginCommands("win32", "C:\\Open Space\\claude.exe")).toEqual([
      {
        command: "cmd.exe",
        args: ["/c", "start", "Reconnexion à Claude", "C:\\Open Space\\claude.exe", "/login"],
      },
    ]);
  });

  it("Linux : essaie plusieurs émulateurs de terminal", () => {
    const commands = buildLoginCommands("linux", "/opt/claude");
    expect(commands.map((c) => c.command)).toEqual(
      expect.arrayContaining(["x-terminal-emulator", "gnome-terminal", "konsole", "xterm"]),
    );
    for (const c of commands)
      expect(c.args).toEqual(expect.arrayContaining(["/opt/claude", "/login"]));
  });
});

describe("TerminalClaudeLogin", () => {
  it("lève avec un message clair quand le binaire Claude embarqué est introuvable", async () => {
    const login = new TerminalClaudeLogin({
      platform: "linux",
      resolveBinary: () => null,
      run: async () => true,
    });
    await expect(login.start()).rejects.toThrow(/binaire Claude/);
  });

  it("essaie les commandes jusqu'à ce que l'une démarre", async () => {
    const tried: string[] = [];
    const login = new TerminalClaudeLogin({
      platform: "linux",
      resolveBinary: () => "/opt/claude",
      run: async (command) => {
        tried.push(command);
        return command === "gnome-terminal";
      },
    });
    await login.start();
    expect(tried.at(-1)).toBe("gnome-terminal");
  });

  it("lève avec la commande à lancer à la main quand aucun terminal ne démarre", async () => {
    const login = new TerminalClaudeLogin({
      platform: "linux",
      resolveBinary: () => "/opt/claude",
      run: async () => false,
    });
    await expect(login.start()).rejects.toThrow(/\/opt\/claude \/login/);
  });
});
