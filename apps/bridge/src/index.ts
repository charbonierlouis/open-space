import { PROTOCOL_VERSION } from "@open-space/shared";
import { loadConfig, resolveWorkspaceRoot } from "./config";
import { BRIDGE_VERSION, createBridgeServer } from "./server";

async function main(): Promise<void> {
  const loaded = loadConfig();
  const config = { ...loaded, workspaceRoot: resolveWorkspaceRoot(loaded.workspaceRoot) };
  const server = await createBridgeServer(config);

  console.log(`Open Space bridge v${BRIDGE_VERSION} (protocole v${PROTOCOL_VERSION})`);
  console.log(`Écoute sur ws://${config.host}:${server.port}`);
  console.log(`Origins autorisées : ${config.allowedOrigins.join(", ")}`);
  console.log(`Racine des espaces de travail : ${config.workspaceRoot}`);
  console.log(`Agents simultanés max : ${config.maxConcurrentAgents}`);
  console.log("");
  console.log("Token d'appairage (à coller dans l'app) :");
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
  console.error("Échec du démarrage du bridge :", err instanceof Error ? err.message : err);
  process.exit(1);
});
