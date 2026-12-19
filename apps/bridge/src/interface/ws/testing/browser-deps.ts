import type { CommandDispatcherDeps } from "../command-dispatcher";

/** Cas d'usage du navigateur sans effet, pour les tests du dispatcher qui n'en parlent pas. */
export const inertBrowserDeps: Pick<
  CommandDispatcherDeps,
  "watchBrowser" | "unwatchBrowser" | "stopBrowser" | "takeOverBrowser" | "resumeBrowser"
> = {
  watchBrowser: { execute: () => "ok" },
  unwatchBrowser: { execute: () => {} },
  stopBrowser: { execute: () => Promise.resolve(true) },
  takeOverBrowser: { execute: () => Promise.resolve("ok") },
  resumeBrowser: { execute: () => "ok" },
};

/** Livrables (#124) sans effet, pour les tests du dispatcher qui n'en parlent pas. */
export const inertDeliverableDeps: Pick<
  CommandDispatcherDeps,
  "readDeliverable" | "revealDeliverable"
> = {
  readDeliverable: { execute: () => {} },
  revealDeliverable: { execute: () => {} },
};

/** `models.check` sans effet, pour les tests du dispatcher qui n'en parlent pas. */
export const inertModelDeps: Pick<CommandDispatcherDeps, "checkModels"> = {
  checkModels: { execute: () => Promise.resolve({ status: "unknown" }) },
};

/** `claude.check` (#163) sans effet, pour les tests du dispatcher qui n'en parlent pas. */
export const inertClaudeSignInDeps: Pick<CommandDispatcherDeps, "checkClaudeSignIn"> = {
  checkClaudeSignIn: { execute: () => Promise.resolve("unknown") },
};

/** Connexion à Claude (#216) sans effet, pour les tests du dispatcher qui n'en parlent pas. */
export const inertClaudeLoginDeps: Pick<CommandDispatcherDeps, "startClaudeLogin"> = {
  startClaudeLogin: { execute: () => Promise.resolve({ type: "claude.login_started" }) },
};

/** Mise à jour de l'assistant (#155) sans effet, pour les tests du dispatcher qui n'en parlent pas. */
export const inertUpdateDeps: Pick<CommandDispatcherDeps, "updateBridge"> = {
  updateBridge: { execute: () => Promise.resolve() },
};

/** Découverte des outils installés dans Claude (#148) sans effet, pour les tests du dispatcher qui n'en parlent pas. */
export const inertDiscoveryDeps: Pick<CommandDispatcherDeps, "discoverTools" | "storeToolSecrets"> =
  {
    discoverTools: {
      execute: () => Promise.resolve({ sources: [], entries: [], truncated: false }),
    },
    storeToolSecrets: { execute: () => Promise.resolve([]) },
  };

/** Sonde d'adresse MCP (#192) sans effet, pour les tests du dispatcher qui n'en parlent pas. */
export const inertProbeDeps: Pick<CommandDispatcherDeps, "probeTool"> = {
  probeTool: { execute: () => Promise.resolve({ outcome: "unreachable" }) },
};

/** Réponses aux actions d'organisation (#212) sans effet, pour les tests du dispatcher qui n'en parlent pas. */
export const inertAgentActionDeps: Pick<CommandDispatcherDeps, "agentActions"> = {
  agentActions: { answer: () => "ignored" },
};
