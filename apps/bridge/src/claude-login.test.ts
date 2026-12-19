import { describe, expect, it } from "vitest";
import { BINARY_ENV_VAR, buildLoginCommands, spawnDetached } from "./claude-login";

describe("point d'entrée « claude-login » (coque de bureau, #218)", () => {
  it("expose les commandes du bridge qui ouvrent `claude /login` dans un terminal", () => {
    const [windows] = buildLoginCommands("win32", "C:\\claude.exe");
    expect(windows?.command).toBe("powershell.exe");
    expect(windows?.env).toEqual({ [BINARY_ENV_VAR]: "C:\\claude.exe" });
  });

  it("expose le lanceur détaché du bridge", () => {
    expect(typeof spawnDetached).toBe("function");
  });
});
