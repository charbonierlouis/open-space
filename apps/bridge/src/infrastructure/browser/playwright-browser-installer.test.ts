import { describe, expect, it } from "vitest";
import { PlaywrightBrowserInstaller, type ExecFileFn } from "./playwright-browser-installer";

interface Call {
  file: string;
  args: readonly string[];
  options: Record<string, unknown>;
}

function recorder(error: Error | null = null) {
  const calls: Call[] = [];
  const execFile: ExecFileFn = (file, args, options, callback) => {
    calls.push({ file, args, options: options as Record<string, unknown> });
    callback(error, "", "");
  };
  return { calls, execFile };
}

const DIRECTORY = "/home/u/.open-space/browsers";
const make = (execFile: ExecFileFn, env: NodeJS.ProcessEnv = { PATH: "/usr/bin" }) =>
  new PlaywrightBrowserInstaller({
    directory: DIRECTORY,
    execFile,
    nodePath: "/usr/bin/node",
    cliPath: "/app/node_modules/playwright-core/cli.js",
    env,
  });

describe("PlaywrightBrowserInstaller", () => {
  it("lance « playwright-core install chromium » via execFile, sans shell", async () => {
    const { calls, execFile } = recorder();
    expect(await make(execFile).install(new AbortController().signal)).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.file).toBe("/usr/bin/node");
    expect(calls[0]!.args).toEqual([
      "/app/node_modules/playwright-core/cli.js",
      "install",
      "--no-shell",
      "chromium",
    ]);
    expect(calls[0]!.options.shell).toBeFalsy();
  });

  it("télécharge dans le dossier des navigateurs du bridge", async () => {
    const { calls, execFile } = recorder();
    await make(execFile, { PATH: "/usr/bin", PLAYWRIGHT_BROWSERS_PATH: "/ailleurs" }).install(
      new AbortController().signal,
    );
    const env = calls[0]!.options.env as NodeJS.ProcessEnv;
    expect(env.PLAYWRIGHT_BROWSERS_PATH).toBe(DIRECTORY);
    expect(env.PATH).toBe("/usr/bin");
  });

  it("échec du processus : ok false", async () => {
    const { execFile } = recorder(new Error("exit 1"));
    expect(await make(execFile).install(new AbortController().signal)).toEqual({ ok: false });
  });

  it("transmet le signal d'arrêt et refuse sans lancer s'il est déjà levé", async () => {
    const { calls, execFile } = recorder();
    const controller = new AbortController();
    await make(execFile).install(controller.signal);
    expect(calls[0]!.options.signal).toBe(controller.signal);

    const aborted = new AbortController();
    aborted.abort();
    const second = recorder();
    expect(await make(second.execFile).install(aborted.signal)).toEqual({ ok: false });
    expect(second.calls).toHaveLength(0);
  });

  it("borne la durée du téléchargement", async () => {
    const { calls, execFile } = recorder();
    await make(execFile).install(new AbortController().signal);
    expect(calls[0]!.options.timeout).toBeGreaterThan(0);
  });

  it("expose le dossier de téléchargement", () => {
    expect(make(recorder().execFile).directory).toBe(DIRECTORY);
  });
});
