// Point d'entrée du CLI : charge la configuration, assemble le bridge (`composition.ts`), affiche la
// bannière et gère les signaux d'arrêt.
import { homedir } from "node:os";
import { PROTOCOL_VERSION } from "@open-space/shared/domain";
import { resolveWorkspaceRoot } from "./application/resolve-workspace-root";
import { composeBridge } from "./composition";
import { errorMessage } from "./domain/errors";
import { loadConfig } from "./infrastructure/config/load-config";
import { NodeWorkspaceFileSystem } from "./infrastructure/fs/node-workspace-file-system";
import { BRIDGE_VERSION } from "./interface/ws/bridge-server";

async function main(): Promise<void> {
  const loaded = loadConfig();
  const config = {
    ...loaded,
    workspaceRoot: resolveWorkspaceRoot(
      new NodeWorkspaceFileSystem(),
      loaded.workspaceRoot,
      homedir(),
    ),
  };
  const server = await composeBridge(config, {
    // Bannière avant le premier code : le code (affiché par l'adapter du terminal) suit, puis le token.
    onListening: (listening) => {
      console.log(`Open Space bridge v${BRIDGE_VERSION} (protocole v${PROTOCOL_VERSION})`);
      console.log(`Écoute sur ws://${config.host}:${listening.port}`);
      console.log(`Origins autorisées : ${config.allowedOrigins.join(", ")}`);
      console.log(`Racine des espaces de travail : ${config.workspaceRoot}`);
      console.log(`Dossier des plugins : ${config.pluginsRoot}`);
      console.log(`Agents simultanés max : ${config.maxConcurrentAgents}`);
      console.log("");
    },
  });
  console.log("Token (réglages avancés) :");
  console.log(`  ${server.token}`);
  console.log("");

  let stopping = false;
  const shutdown = (signal: string): void => {
    if (stopping) {
      console.log(`${signal} reçu une seconde fois, sortie immédiate.`);
      process.exit(1);
    }
    stopping = true;
    console.log(`${signal} reçu, arrêt du bridge…`);
    void server.close().then(() => process.exit(0));
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err: unknown) => {
  console.error("Échec du démarrage du bridge :", errorMessage(err));
  process.exit(1);
});
