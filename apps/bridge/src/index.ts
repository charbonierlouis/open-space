import { PROTOCOL_VERSION } from "@open-space/shared";
import { loadConfig } from "./config";

const BRIDGE_VERSION = "0.0.0";

function main(): void {
  const config = loadConfig();

  console.log(`Open Space bridge v${BRIDGE_VERSION} (protocole v${PROTOCOL_VERSION})`);
  console.log(`Configuration : ws://${config.host}:${config.port}`);
  console.log("Le serveur WebSocket et l'intégration Claude arrivent dans les issues #2 et #3.");
}

main();
