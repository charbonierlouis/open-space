import { describe, expect, it } from "vitest";
import { ClaudeConnectorLoginError } from "../../application/ports/claude-connector-login";
import {
  buildConnectorLoginCommands,
  CONNECTOR_NAME_ENV_VAR,
  TerminalClaudeConnectorLogin,
  type TerminalRun,
} from "./terminal-claude-connector-login";

describe("buildConnectorLoginCommands (#290, D6)", () => {
  it("Windows : binaire et nom passent par l'environnement, jamais par la ligne interprétée", () => {
    const [command, ...others] = buildConnectorLoginCommands(
      "win32",
      "C:\\sdk\\claude.exe",
      "claude.ai Figma",
    );
    expect(others).toEqual([]);
    expect(command!.command).toBe("powershell.exe");
    const line = command!.args.join(" ");
    expect(line).toContain("$env:OPEN_SPACE_CLAUDE_BINARY");
    expect(line).toContain(`$env:${CONNECTOR_NAME_ENV_VAR}`);
    expect(line).toContain("-Wait");
    expect(line).not.toContain("Figma");
    expect(line).not.toContain("claude.exe");
    expect(command!.env).toEqual({
      OPEN_SPACE_CLAUDE_BINARY: "C:\\sdk\\claude.exe",
      [CONNECTOR_NAME_ENV_VAR]: "claude.ai Figma",
    });
  });

  it("macOS : osascript, binaire et nom entre guillemets simples", () => {
    const [command] = buildConnectorLoginCommands("darwin", "/sdk/claude", "mon serveur");
    expect(command!.command).toBe("osascript");
    expect(command!.args[1]).toContain(`'/sdk/claude' mcp login 'mon serveur'`);
  });

  it("Linux : émulateurs essayés dans l'ordre, nom comme argument séparé", () => {
    const commands = buildConnectorLoginCommands("linux", "/opt/claude", "github");
    expect(commands.map((c) => c.command)).toEqual([
      "x-terminal-emulator",
      "gnome-terminal",
      "konsole",
      "xfce4-terminal",
      "xterm",
    ]);
    expect(commands[0]!.args).toEqual(["-e", "/opt/claude", "mcp", "login", "github"]);
    expect(commands[1]!.args).toEqual(["--", "/opt/claude", "mcp", "login", "github"]);
  });
});

function setup(platform: string, binary: string | null, accept: (command: string) => boolean) {
  const runs: Array<{ command: string; args: string[]; env?: Record<string, string> }> = [];
  const closed = Promise.resolve();
  const run: TerminalRun = (command, args, env) => {
    runs.push({ command, args, ...(env ? { env } : {}) });
    return Promise.resolve(accept(command) ? { started: true, closed } : { started: false });
  };
  const login = new TerminalClaudeConnectorLogin({ platform, resolveBinary: () => binary, run });
  return { login, runs, closed };
}

describe("TerminalClaudeConnectorLogin (#290, D6)", () => {
  it("binaire introuvable : binary_not_found, rien n'est lancé", async () => {
    const { login, runs } = setup("win32", null, () => true);
    await expect(login.start("github")).rejects.toMatchObject({ reason: "binary_not_found" });
    await expect(login.start("github")).rejects.toBeInstanceOf(ClaudeConnectorLoginError);
    expect(runs).toEqual([]);
  });

  it("un nom que le terminal ne peut pas porter n'est jamais lancé", async () => {
    for (const name of ['a"; calc', "$(calc)", "`x`", "a\\b", "-x", "a\nb", ""]) {
      const { login, runs } = setup("linux", "/sdk/claude", () => true);
      await expect(login.start(name)).rejects.toMatchObject({ reason: "failed" });
      expect(runs).toEqual([]);
    }
  });

  it("Windows : rend la promesse de fermeture du terminal", async () => {
    const { login, closed } = setup("win32", "C:\\sdk\\claude.exe", () => true);
    expect((await login.start("github")).closed).toBe(closed);
  });

  it("Linux et macOS : pas de signal de fermeture fiable (le bridge relit après un délai)", async () => {
    for (const platform of ["linux", "darwin"]) {
      const { login } = setup(platform, "/sdk/claude", () => true);
      expect((await login.start("github")).closed).toBeUndefined();
    }
  });

  it("Linux : s'arrête au premier émulateur qui démarre", async () => {
    const { login, runs } = setup("linux", "/sdk/claude", (c) => c === "konsole");
    await login.start("github");
    expect(runs.map((r) => r.command)).toEqual([
      "x-terminal-emulator",
      "gnome-terminal",
      "konsole",
    ]);
  });

  it("aucun terminal ne démarre : no_terminal, sans chemin ni nom dans l'erreur", async () => {
    const { login } = setup("linux", "/secret/claude", () => false);
    const error = await login.start("mon-serveur").then(
      () => new Error("aucune erreur"),
      (e: unknown) => e as Error,
    );
    expect(error).toMatchObject({ reason: "no_terminal" });
    expect(error.message).not.toContain("/secret");
    expect(error.message).not.toContain("mon-serveur");
  });
});
