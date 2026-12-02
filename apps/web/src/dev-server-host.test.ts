import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Le serveur de développement doit écouter sur le nom d'hôte que l'on tape dans le navigateur
 * (`localhost`). Clerk réécrit chaque requête vers l'URL demandée ; si Next croit avoir une autre
 * origine (`127.0.0.1`), il relaie la réécriture comme une URL externe vers `localhost`, qui sur
 * macOS se résout d'abord en `::1` (où rien n'écoute) : « Failed to proxy … socket hang up ».
 */
describe("script de développement du web", () => {
  const pkg = JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8")) as {
    scripts: Record<string, string>;
  };

  it("écoute sur localhost, en boucle locale uniquement", () => {
    expect(pkg.scripts.dev).toMatch(/next dev\b.*(?:-H|--hostname) localhost\b/);
  });
});
