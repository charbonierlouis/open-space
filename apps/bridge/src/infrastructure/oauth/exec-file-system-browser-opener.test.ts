import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import {
  ExecFileSystemBrowserOpener,
  type SpawnFn,
  type SpawnedProcess,
} from "./exec-file-system-browser-opener";

class FakeProcess extends EventEmitter implements SpawnedProcess {
  unrefCalled = false;
  unref(): void {
    this.unrefCalled = true;
  }
}

/** `outcome` : événement émis (après le retour de `spawn`) ; `none` : le programme ne rend jamais la main. */
function recorder(outcome: "spawn" | "error" | "none" = "spawn") {
  const calls: Array<{ file: string; args: readonly string[]; options: object }> = [];
  const processes: FakeProcess[] = [];
  const spawn: SpawnFn = (file, args, options) => {
    calls.push({ file, args, options });
    const child = new FakeProcess();
    processes.push(child);
    if (outcome === "spawn") setImmediate(() => child.emit("spawn"));
    if (outcome === "error") setImmediate(() => child.emit("error", new Error("ENOENT")));
    return child;
  };
  return { calls, processes, spawn };
}

const URL_OK = "https://auth.example/authorize?client_id=a&state=b%20c";

describe("ExecFileSystemBrowserOpener", () => {
  it.each([
    ["darwin", "open", [URL_OK]],
    ["linux", "xdg-open", [URL_OK]],
    ["win32", "rundll32.exe", ["url.dll,FileProtocolHandler", URL_OK]],
  ] as const)("%s : %s, l'adresse est UN argument, sans shell", async (platform, program, args) => {
    const { calls, spawn } = recorder();
    expect(await new ExecFileSystemBrowserOpener({ platform, spawn }).open(URL_OK)).toBe("opened");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.file).toBe(program);
    expect(calls[0]!.args).toEqual(args);
    expect(calls[0]!.options).not.toHaveProperty("shell");
  });

  it("détaché, sans flux, et libéré : un xdg-open qui ne rend pas la main ne bloque rien", async () => {
    const { calls, processes, spawn } = recorder("spawn");
    await new ExecFileSystemBrowserOpener({ platform: "linux", spawn }).open(URL_OK);
    expect(calls[0]!.options).toMatchObject({ detached: true, stdio: "ignore", windowsHide: true });
    expect(processes[0]!.unrefCalled).toBe(true);
  });

  it("réussi dès l'événement spawn, sans attendre la fin du programme", async () => {
    const { spawn } = recorder("spawn");
    // Le programme n'émet jamais « exit » : la promesse doit tout de même se résoudre.
    expect(await new ExecFileSystemBrowserOpener({ platform: "linux", spawn }).open(URL_OK)).toBe(
      "opened",
    );
  });

  it("événement error (programme introuvable) : unavailable", async () => {
    const { spawn } = recorder("error");
    expect(await new ExecFileSystemBrowserOpener({ platform: "linux", spawn }).open(URL_OK)).toBe(
      "unavailable",
    );
  });

  it("spawn lève : unavailable", async () => {
    const opener = new ExecFileSystemBrowserOpener({
      platform: "linux",
      spawn: () => {
        throw new Error("boom");
      },
    });
    expect(await opener.open(URL_OK)).toBe("unavailable");
  });

  it.each([
    "file:///etc/passwd",
    "javascript:alert(1)",
    "--help",
    "-a /bin/sh",
    "http://auth.example/x",
    "https://auth.example/a b",
    "https://auth.example/a\nb",
    "https://u:p@auth.example/x",
    "pas une url",
    "",
  ])("adresse refusée sans rien lancer : %j", async (url) => {
    const { calls, spawn } = recorder();
    expect(await new ExecFileSystemBrowserOpener({ platform: "linux", spawn }).open(url)).toBe(
      "unavailable",
    );
    expect(calls).toEqual([]);
  });

  it("http accepté vers une adresse de bouclage (connecteur local)", async () => {
    const { calls, spawn } = recorder();
    const opener = new ExecFileSystemBrowserOpener({ platform: "linux", spawn });
    expect(await opener.open("http://127.0.0.1:9100/authorize?x=1")).toBe("opened");
    expect(calls).toHaveLength(1);
  });
});
