import { parseBridgeVersion } from "../../domain/connection/bridge-version";
import pkg from "../../../package.json" with { type: "json" };

/**
 * Version du bridge : celle de son `package.json` (semver strict, vérifiée au chargement). Le JSON
 * est embarqué par le build (tsup) dans le CLI comme dans la coque de bureau.
 */
export const BRIDGE_VERSION: string = parseBridgeVersion(pkg.version);
