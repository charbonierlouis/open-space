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

/** Journal muet (#463), pour les tests du dispatcher qui n'en parlent pas. */
export const inertLoggerDeps: Pick<CommandDispatcherDeps, "logger"> = {
  logger: { info: () => {} },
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

/** Découverte des plugins installés dans Claude (#148) sans effet, pour les tests du dispatcher qui n'en parlent pas. */
export const inertDiscoveryDeps: Pick<CommandDispatcherDeps, "discoverTools"> = {
  discoverTools: {
    execute: () => Promise.resolve({ sources: [], entries: [], truncated: false }),
  },
};

/** Connecteurs Claude Code (#290) sans effet, pour les tests du dispatcher qui n'en parlent pas. */
export const inertConnectorDeps: Pick<
  CommandDispatcherDeps,
  | "listConnectors"
  | "addConnector"
  | "loginConnector"
  | "removeConnector"
  | "trustConnector"
  | "discoverClaudeDesktop"
  | "importDesktopConnector"
> = {
  listConnectors: { execute: () => Promise.resolve({ state: "unavailable" }) },
  addConnector: {
    execute: ({ requestId }) =>
      Promise.resolve({ type: "connector.add_failed", requestId, reason: "failed" }),
  },
  loginConnector: {
    execute: (name) => Promise.resolve({ type: "connector.login_failed", name, reason: "failed" }),
  },
  removeConnector: {
    execute: ({ requestId }) =>
      Promise.resolve({ type: "connector.remove_failed", requestId, reason: "failed" }),
  },
  trustConnector: {
    execute: ({ name }) =>
      Promise.resolve({ type: "connector.trust_failed", name, reason: "failed" }),
  },
  discoverClaudeDesktop: { execute: () => Promise.resolve({ state: "absent" }) },
  importDesktopConnector: {
    execute: ({ requestId }) =>
      Promise.resolve({ type: "connector.import_failed", requestId, reason: "failed" }),
  },
};

/** Réponses aux actions d'organisation (#212) sans effet, pour les tests du dispatcher qui n'en parlent pas. */
export const inertAgentActionDeps: Pick<CommandDispatcherDeps, "agentActions"> = {
  agentActions: { answer: () => "ignored" },
};

/** Message, pause et reprise d'une tâche (#420, #422) sans effet, pour les tests du dispatcher qui n'en parlent pas. */
export const inertTaskMessageDeps: Pick<
  CommandDispatcherDeps,
  "sendTaskMessage" | "pauseTask" | "resumeTask"
> = {
  sendTaskMessage: { execute: () => null },
  pauseTask: { execute: () => null },
  resumeTask: { execute: () => null },
};

/** Discussion avec un agent (#329) inerte. */
export const inertAgentChatDeps = {
  chatWithAgent: { execute: () => Promise.resolve(), reject: () => {}, cancel: () => {} },
};
