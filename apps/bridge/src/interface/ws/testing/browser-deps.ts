import type { CommandDispatcherDeps } from "../command-dispatcher";

/** Cas d'usage du navigateur sans effet, pour les tests du dispatcher qui n'en parlent pas. */
export const inertBrowserDeps: Pick<
  CommandDispatcherDeps,
  "watchBrowser" | "unwatchBrowser" | "stopBrowser"
> = {
  watchBrowser: { execute: () => "ok" },
  unwatchBrowser: { execute: () => {} },
  stopBrowser: { execute: () => Promise.resolve(true) },
};
