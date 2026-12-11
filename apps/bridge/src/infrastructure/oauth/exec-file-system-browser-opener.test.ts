import { describe, expect, it } from "vitest";
import type { ExecFileFn } from "../system/system-file-revealer";
import { ExecFileSystemBrowserOpener } from "./exec-file-system-browser-opener";

function recorder(error: (Error & { code?: unknown }) | null = null) {
  const calls: Array<{ file: string; args: readonly string[]; options: object }> = [];
  const exec: ExecFileFn = (file, args, options, callback) => {
    calls.push({ file, args, options });
    callback(error);
  };
  return { calls, exec };
}

const URL_OK = "https://auth.example/authorize?client_id=a&state=b%20c";

describe("ExecFileSystemBrowserOpener", () => {
  it.each([
    ["darwin", "open", [URL_OK]],
    ["linux", "xdg-open", [URL_OK]],
    ["win32", "rundll32.exe", ["url.dll,FileProtocolHandler", URL_OK]],
  ] as const)("%s : %s, l'adresse est UN argument, sans shell", async (platform, program, args) => {
    const { calls, exec } = recorder();
    const opener = new ExecFileSystemBrowserOpener({ platform, exec });
    expect(await opener.open(URL_OK)).toBe("opened");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.file).toBe(program);
    expect(calls[0]!.args).toEqual(args);
    expect(calls[0]!.options).not.toHaveProperty("shell");
  });

  it("le lancement échoue : unavailable", async () => {
    const { exec } = recorder(Object.assign(new Error("ENOENT"), { code: "ENOENT" }));
    expect(await new ExecFileSystemBrowserOpener({ platform: "linux", exec }).open(URL_OK)).toBe(
      "unavailable",
    );
  });

  it("l'exécution lève : unavailable", async () => {
    const opener = new ExecFileSystemBrowserOpener({
      platform: "linux",
      exec: () => {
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
    const { calls, exec } = recorder();
    expect(await new ExecFileSystemBrowserOpener({ platform: "linux", exec }).open(url)).toBe(
      "unavailable",
    );
    expect(calls).toEqual([]);
  });

  it("http accepté vers une adresse de bouclage (connecteur local)", async () => {
    const { calls, exec } = recorder();
    const opener = new ExecFileSystemBrowserOpener({ platform: "linux", exec });
    expect(await opener.open("http://127.0.0.1:9100/authorize?x=1")).toBe("opened");
    expect(calls).toHaveLength(1);
  });
});
