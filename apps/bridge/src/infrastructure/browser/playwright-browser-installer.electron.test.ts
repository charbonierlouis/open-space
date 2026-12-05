import { describe, expect, it } from "vitest";
import { PlaywrightBrowserInstaller, type ExecFileFn } from "./playwright-browser-installer";

// Dans le processus utilitaire d'Electron, `process.execPath` est le binaire Electron : sans
// ELECTRON_RUN_AS_NODE il lancerait l'application au lieu du script d'installation.

function envOf(runAsNode?: boolean): NodeJS.ProcessEnv {
  let seen: NodeJS.ProcessEnv = {};
  const execFile: ExecFileFn = (_file, _args, options, callback) => {
    seen = options.env;
    callback(null, "", "");
  };
  void new PlaywrightBrowserInstaller({
    directory: "/d",
    execFile,
    nodePath: "/usr/bin/electron",
    cliPath: "/cli.js",
    env: { PATH: "/usr/bin" },
    ...(runAsNode === undefined ? {} : { runAsNode }),
  }).install(new AbortController().signal);
  return seen;
}

describe("PlaywrightBrowserInstaller sous Electron", () => {
  it("demande au binaire de se comporter comme Node (ELECTRON_RUN_AS_NODE=1)", () => {
    expect(envOf(true).ELECTRON_RUN_AS_NODE).toBe("1");
  });

  it("ne touche pas à l'environnement avec un vrai Node", () => {
    expect(envOf(false).ELECTRON_RUN_AS_NODE).toBeUndefined();
  });

  it("par défaut, suit la présence d'Electron dans le processus courant", () => {
    const expected = process.versions.electron ? "1" : undefined;
    expect(envOf().ELECTRON_RUN_AS_NODE).toBe(expected);
  });
});
