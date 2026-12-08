// Point d'entrée du CLI : charge la configuration, assemble le bridge (`composition.ts`), affiche la
// bannière et gère les signaux d'arrêt.
import { PROTOCOL_VERSION } from "@open-space/shared/domain";
import { errorMessage } from "./domain/errors";
import { startEmbeddedBridge } from "./embedded";
import { BRIDGE_VERSION } from "./infrastructure/config/bridge-version";

async function main(): Promise<void> {
  const { server } = await startEmbeddedBridge({
    // Bannière avant le premier code : le code (affiché par l'adapter du terminal) suit, puis le token.
    onListening: (listening, config) => {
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
